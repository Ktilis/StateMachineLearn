// Package machine implements a deterministic state-machine interpreter.
// Definitions are data, never executable code. All runtime storage is in memory.
package machine

import (
	"fmt"
	"sort"
	"strings"
	"unicode/utf8"
)

const (
	InitialState   = "1"
	MaxSourceBytes = 64 * 1024
	DefaultSource  = "1:login:2\n2:show:2\n2:logout:1"
)

type Transition struct {
	Event  string `json:"event"`
	Target string `json:"target"`
}

type StateView struct {
	ID          string       `json:"id"`
	Transitions []Transition `json:"transitions"`
}

type SchemaView struct {
	Version      uint64      `json:"version"`
	InitialState string      `json:"initialState"`
	Source       string      `json:"source"`
	States       []StateView `json:"states"`
}

type state struct {
	id          string
	transitions map[string]string
}

// Definition is immutable after publication. Its maps are private and no API
// returns references to them. clone also copies the graph for each prototype copy.
type Definition struct {
	version uint64
	source  string
	states  map[string]*state
}

type ValidationError struct {
	Line    int    `json:"line,omitempty"`
	Message string `json:"message"`
}

func (e *ValidationError) Error() string {
	if e.Line > 0 {
		return fmt.Sprintf("Строка %d: %s", e.Line, e.Message)
	}
	return e.Message
}

func invalid(line int, message string) error {
	return &ValidationError{Line: line, Message: message}
}

// Parse accepts the original source:event:target format. State 1 must exist,
// including when it appears only as a target. Blank lines and a UTF-8 BOM are OK.
func Parse(source string) (*Definition, error) {
	if len(source) > MaxSourceBytes {
		return nil, invalid(0, "Размер схемы превышает 64 КиБ")
	}
	if !utf8.ValidString(source) {
		return nil, invalid(0, "Файл должен быть в кодировке UTF-8")
	}
	source = strings.TrimPrefix(source, "\uFEFF")
	source = strings.ReplaceAll(source, "\r\n", "\n")
	d := &Definition{source: strings.TrimSpace(source), states: make(map[string]*state)}
	for index, raw := range strings.Split(source, "\n") {
		line := strings.TrimSpace(raw)
		if line == "" {
			continue
		}
		parts := strings.Split(line, ":")
		if len(parts) != 3 {
			return nil, invalid(index+1, "Ожидается формат источник:событие:цель")
		}
		for i := range parts {
			parts[i] = strings.TrimSpace(parts[i])
			if parts[i] == "" {
				return nil, invalid(index+1, "Источник, событие и цель не могут быть пустыми")
			}
			if strings.ContainsAny(parts[i], "\x00\r") {
				return nil, invalid(index+1, "Недопустимый управляющий символ")
			}
		}
		from, event, target := parts[0], parts[1], parts[2]
		for _, id := range []string{from, target} {
			if _, ok := d.states[id]; !ok {
				d.states[id] = &state{id: id, transitions: make(map[string]string)}
			}
		}
		if _, exists := d.states[from].transitions[event]; exists {
			return nil, invalid(index+1, fmt.Sprintf("Событие %q уже определено для состояния %q", event, from))
		}
		d.states[from].transitions[event] = target
	}
	if len(d.states) == 0 {
		return nil, invalid(0, "Схема пуста")
	}
	if _, ok := d.states[InitialState]; !ok {
		return nil, invalid(0, "В схеме обязательно должно быть начальное состояние 1")
	}
	return d, nil
}

func (d *Definition) clone() *Definition {
	copy := &Definition{version: d.version, source: d.source, states: make(map[string]*state, len(d.states))}
	for id, s := range d.states {
		transitions := make(map[string]string, len(s.transitions))
		for event, target := range s.transitions {
			transitions[event] = target
		}
		copy.states[id] = &state{id: id, transitions: transitions}
	}
	return copy
}

// StateIterator is an explicit Iterator: it hides the map representation and
// visits every state exactly once in stable ID order. It does not execute events.
type StateIterator struct {
	definition *Definition
	ids        []string
	position   int
}

func (d *Definition) Iterator() *StateIterator {
	ids := make([]string, 0, len(d.states))
	for id := range d.states {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	return &StateIterator{definition: d, ids: ids}
}

func (it *StateIterator) Next() (StateView, bool) {
	if it.position >= len(it.ids) {
		return StateView{}, false
	}
	id := it.ids[it.position]
	it.position++
	return StateView{ID: id, Transitions: transitionsView(it.definition.states[id])}, true
}

func transitionsView(s *state) []Transition {
	result := make([]Transition, 0, len(s.transitions))
	for event, target := range s.transitions {
		result = append(result, Transition{Event: event, Target: target})
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Event < result[j].Event })
	return result
}

func (d *Definition) View() SchemaView {
	result := SchemaView{Version: d.version, InitialState: InitialState, Source: d.source, States: make([]StateView, 0, len(d.states))}
	it := d.Iterator()
	for s, ok := it.Next(); ok; s, ok = it.Next() {
		result.States = append(result.States, s)
	}
	return result
}
