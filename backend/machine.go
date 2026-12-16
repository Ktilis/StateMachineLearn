package main

import (
	"strings"
	"sync"
)

type Machine struct {
	mu           sync.Mutex
	id           string
	schema       *Schema
	currentState string
	revision     uint64
}

func NewMachine(schema *Schema) *Machine {
	return &Machine{schema: schema, currentState: "1"}
}

// Prototype: копируем данные, но не мьютекс и не идентификатор.
func (m *Machine) Clone() *Machine {
	m.mu.Lock()
	defer m.mu.Unlock()
	return &Machine{
		schema:       &Schema{version: m.schema.version, source: m.schema.source, states: copyStates(m.schema.states)},
		currentState: m.currentState,
		revision:     m.revision,
	}
}

// Снимок соответствует Instance в OpenAPI.
type Snapshot struct {
	ID              string       `json:"id"`
	SchemaVersion   uint64       `json:"schemaVersion"`
	CurrentState    string       `json:"currentState"`
	Revision        uint64       `json:"revision"`
	Schema          SchemaView   `json:"schema"`
	AvailableEvents []Transition `json:"availableEvents"`
}

type EventResult struct {
	Status        string   `json:"status"`
	Event         string   `json:"event"`
	PreviousState string   `json:"previousState"`
	Instance      Snapshot `json:"instance"`
}

// Вызывается только когда m.mu уже захвачен.
func (m *Machine) snapshotLocked() Snapshot {
	return Snapshot{
		ID: m.id, SchemaVersion: m.schema.version, CurrentState: m.currentState,
		Revision: m.revision, Schema: m.schema.View(), AvailableEvents: m.schema.Transitions(m.currentState),
	}
}

func (m *Machine) Snapshot() Snapshot {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.snapshotLocked()
}

// Проверка состояния, переход и создание снимка выполняются под одной блокировкой.
func (m *Machine) Work(event, currentState string) EventResult {
	m.mu.Lock()
	defer m.mu.Unlock()
	event = strings.TrimSpace(event)
	previous := m.currentState
	status := "Illegal"
	if target, ok := m.schema.states[previous][event]; currentState == previous && ok {
		m.currentState = target
		m.revision++
		status = "ok"
	}
	return EventResult{Status: status, Event: event, PreviousState: previous, Instance: m.snapshotLocked()}
}
