package machine

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"strings"
	"sync"
	"sync/atomic"
)

var (
	ErrNotFound = errors.New("Экземпляр машины не найден")
	ErrClosed   = errors.New("Этот экземпляр машины закрыт. Перезагрузите подключение")
)

type Snapshot struct {
	ID              string       `json:"id"`
	SchemaVersion   uint64       `json:"schemaVersion"`
	CurrentState    string       `json:"currentState"`
	Revision        uint64       `json:"revision"`
	Schema          SchemaView   `json:"schema"`
	AvailableEvents []Transition `json:"availableEvents"`
}

type WorkResult struct {
	Status        string   `json:"status"`
	Event         string   `json:"event"`
	PreviousState string   `json:"previousState"`
	Instance      Snapshot `json:"instance"`
}

// Machine is both the configured, never-executed prototype and a client runtime.
// Clone constructs a new object and deep-copies its definition; its mutex is new.
type Machine struct {
	mu           sync.Mutex
	id           string
	definition   *Definition
	currentState string
	revision     uint64
	closed       bool
}

func (m *Machine) Clone(id string) *Machine {
	m.mu.Lock()
	defer m.mu.Unlock()
	return &Machine{id: id, definition: m.definition.clone(), currentState: m.currentState, revision: m.revision}
}

// snapshotLocked returns detached data, safe to serialize after releasing mu.
func (m *Machine) snapshotLocked() Snapshot {
	return Snapshot{ID: m.id, SchemaVersion: m.definition.version, CurrentState: m.currentState,
		Revision: m.revision, Schema: m.definition.View(), AvailableEvents: transitionsView(m.definition.states[m.currentState])}
}

type Registry struct {
	publication sync.Mutex
	current     atomic.Pointer[Machine]
	mu          sync.RWMutex
	instances   map[string]*Machine
	executor    Executor
}

func NewRegistry() *Registry {
	d, err := Parse(DefaultSource)
	if err != nil {
		panic(err)
	} // A compile-time example, covered by tests.
	d.version = 1
	r := &Registry{instances: make(map[string]*Machine)}
	r.current.Store(&Machine{definition: d, currentState: InitialState})
	return r
}

func (r *Registry) CurrentSchema() SchemaView { return r.current.Load().definition.View() }

// Reload validates completely before publication. Failed uploads leave the
// prototype untouched. Concurrent publications get distinct increasing versions.
func (r *Registry) Reload(source string) (SchemaView, error) {
	d, err := Parse(source)
	if err != nil {
		return SchemaView{}, err
	}
	r.publication.Lock()
	defer r.publication.Unlock()
	d.version = r.current.Load().definition.version + 1
	r.current.Store(&Machine{definition: d, currentState: InitialState})
	return d.View(), nil
}

func newID() (string, error) {
	var bytes [16]byte
	if _, err := rand.Read(bytes[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(bytes[:]), nil
}

func (r *Registry) Create() (Snapshot, error) {
	id, err := newID()
	if err != nil {
		return Snapshot{}, err
	}
	// This single load is the creation's schema-version selection point.
	m := r.current.Load().Clone(id)
	snapshot := m.snapshotLocked() // Not published to other goroutines yet.
	r.mu.Lock()
	r.instances[id] = m
	r.mu.Unlock()
	return snapshot, nil
}

func (r *Registry) lookup(id string) (*Machine, error) {
	r.mu.RLock()
	m, ok := r.instances[id]
	r.mu.RUnlock()
	if !ok {
		return nil, ErrNotFound
	}
	return m, nil
}

func (r *Registry) Get(id string) (Snapshot, error) {
	m, err := r.lookup(id)
	if err != nil {
		return Snapshot{}, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return Snapshot{}, ErrClosed
	}
	return m.snapshotLocked(), nil
}

// Work resolves an API identity before handing the instance to the executor.
func (r *Registry) Work(id, event string) (WorkResult, error) {
	m, err := r.lookup(id)
	if err != nil {
		return WorkResult{}, err
	}
	return r.executor.Work(m, event)
}

// Executor is universal and stateless. Its Work method takes a machine instance
// and an event, as required by the original assignment.
type Executor struct{}

// Work serializes read/check/transition/snapshot for this instance only.
func (e Executor) Work(m *Machine, event string) (WorkResult, error) {
	event = strings.TrimSpace(event)
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return WorkResult{}, ErrClosed
	}
	previous := m.currentState
	target, allowed := m.definition.states[previous].transitions[event]
	status := "Illegal"
	if allowed {
		m.currentState = target
		m.revision++
		status = "ok"
	}
	return WorkResult{Status: status, Event: event, PreviousState: previous, Instance: m.snapshotLocked()}, nil
}

// Restart closes only the old client runtime. Its lock also guards Work, so a
// late event can never be transferred to the new runtime.
func (r *Registry) Restart(id string) (Snapshot, error) {
	old, err := r.lookup(id)
	if err != nil {
		return Snapshot{}, err
	}
	old.mu.Lock()
	defer old.mu.Unlock()
	if old.closed {
		return Snapshot{}, ErrClosed
	}
	newID, err := newID()
	if err != nil {
		return Snapshot{}, err
	}
	next := r.current.Load().Clone(newID)
	snapshot := next.snapshotLocked()
	r.mu.Lock()
	r.instances[newID] = next
	old.closed = true
	old.definition = nil // Keep a small tombstone, release the retired graph.
	r.mu.Unlock()
	return snapshot, nil
}

func (r *Registry) Delete(id string) error {
	m, err := r.lookup(id)
	if err != nil {
		return err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.closed = true
	m.definition = nil
	r.mu.Lock()
	delete(r.instances, id)
	r.mu.Unlock()
	return nil
}
