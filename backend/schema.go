package main

import (
	"fmt"
	"sort"
	"strings"
	"unicode/utf8"
)

const MaxSchema = 65536

// Внутреннее представление схемы. После построения карты не изменяются.
type Schema struct {
	version uint64
	source  string
	states  map[string]map[string]string
}

// Builder постепенно собирает схему.
type SchemaBuilder struct {
	states map[string]map[string]string
	lines  []string
}

func NewSchemaBuilder() *SchemaBuilder {
	return &SchemaBuilder{states: make(map[string]map[string]string)}
}

func (b *SchemaBuilder) AddTransition(from, event, target string) error {
	from = strings.TrimSpace(from)
	event = strings.TrimSpace(event)
	target = strings.TrimSpace(target)
	if from == "" || event == "" || target == "" {
		return fmt.Errorf("Источник, событие и цель не могут быть пустыми")
	}
	if b.states[from] == nil {
		b.states[from] = make(map[string]string)
	}
	if _, exists := b.states[from][event]; exists {
		return fmt.Errorf("Повторное определение события")
	}
	if b.states[target] == nil {
		b.states[target] = make(map[string]string)
	}
	b.states[from][event] = target
	b.lines = append(b.lines, from+":"+event+":"+target)
	return nil
}

func (b *SchemaBuilder) Build() (*Schema, error) {
	if _, exists := b.states["1"]; !exists {
		return nil, &SchemaError{Message: "В схеме должно присутствовать начальное состояние 1"}
	}
	return &Schema{states: copyStates(b.states), source: strings.Join(b.lines, "\n")}, nil
}

// Ошибка парсинга хранит номер строки для HTTP-ответа.
type SchemaError struct {
	Line    int
	Message string
}

func (e *SchemaError) Error() string {
	if e.Line > 0 {
		return fmt.Sprintf("Строка %d: %s", e.Line, e.Message)
	}
	return e.Message
}

func ParseSchema(source string) (*Schema, error) {
	if len(source) > MaxSchema {
		return nil, &SchemaError{Message: "Размер схемы превышает 65536 байт"}
	}
	if !utf8.ValidString(source) {
		return nil, &SchemaError{Message: "Ожидается текст в UTF-8"}
	}
	source = strings.TrimPrefix(source, "\uFEFF")
	builder := NewSchemaBuilder()
	for i, line := range strings.Split(source, "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		parts := strings.Split(line, ":")
		if len(parts) != 3 {
			return nil, &SchemaError{Line: i + 1, Message: "Ожидается формат источник:событие:цель"}
		}
		if err := builder.AddTransition(parts[0], parts[1], parts[2]); err != nil {
			return nil, &SchemaError{Line: i + 1, Message: err.Error()}
		}
	}
	return builder.Build()
}

func copyStates(source map[string]map[string]string) map[string]map[string]string {
	result := make(map[string]map[string]string)
	for id, events := range source {
		result[id] = make(map[string]string)
		for event, target := range events {
			result[id][event] = target
		}
	}
	return result
}

// Представления (DTO) для JSON. Они не содержат внутренних карт.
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

func (s *Schema) Transitions(id string) []Transition {
	// make гарантирует [], а не null, если переходов нет.
	result := make([]Transition, 0, len(s.states[id]))
	for event, target := range s.states[id] {
		result = append(result, Transition{Event: event, Target: target})
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Event < result[j].Event })
	return result
}

func (s *Schema) View() SchemaView {
	states := make([]StateView, 0, len(s.states))
	for id := range s.states {
		states = append(states, StateView{ID: id, Transitions: s.Transitions(id)})
	}
	sort.Slice(states, func(i, j int) bool { return states[i].ID < states[j].ID })
	return SchemaView{Version: s.version, InitialState: "1", Source: s.source, States: states}
}
