package main

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"sync"
)

var (
	ErrInstanceNotFound = errors.New("Экземпляр машины не найден")
	ErrInstanceClosed   = errors.New("Этот экземпляр машины закрыт. Перезагрузите подключение")
)

// Facade: все операции клиента проходят через Executor.
type Executor struct {
	mu        sync.RWMutex
	prototype *Machine
	machines  map[string]*Machine // nil — закрытый экземпляр (410)
}

func NewExecutor(source string) (*Executor, error) {
	e := &Executor{machines: make(map[string]*Machine)}
	if _, err := e.Reload(source); err != nil {
		return nil, err
	}
	return e, nil
}

func (e *Executor) Reload(source string) (SchemaView, error) {
	schema, err := ParseSchema(source)
	if err != nil {
		return SchemaView{}, err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	schema.version = 1
	if e.prototype != nil {
		schema.version = e.prototype.schema.version + 1
	}
	e.prototype = NewMachine(schema)
	return schema.View(), nil
}

func (e *Executor) Schema() SchemaView {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.prototype.schema.View()
}

// Вызывается только под эксклюзивной блокировкой e.mu.
func (e *Executor) createLocked() (*Machine, error) {
	var data [16]byte
	for {
		if _, err := rand.Read(data[:]); err != nil {
			return nil, err
		}
		id := hex.EncodeToString(data[:])
		if _, exists := e.machines[id]; !exists {
			machine := e.prototype.Clone()
			machine.id = id
			e.machines[id] = machine
			return machine, nil
		}
	}
}

func (e *Executor) Create() (Snapshot, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	machine, err := e.createLocked()
	if err != nil {
		return Snapshot{}, err
	}
	return machine.Snapshot(), nil
}

// Вызывается под RLock или Lock исполнителя.
// Различаем отсутствующий ID и ID закрытого экземпляра.
func (e *Executor) findLocked(id string) (*Machine, error) {
	machine, exists := e.machines[id]
	if !exists {
		return nil, ErrInstanceNotFound
	}
	if machine == nil {
		return nil, ErrInstanceClosed
	}
	return machine, nil
}

func (e *Executor) Work(id, event, currentState string) (EventResult, error) {
	e.mu.RLock()
	defer e.mu.RUnlock()
	machine, err := e.findLocked(id)
	if err != nil {
		return EventResult{}, err
	}
	return machine.Work(event, currentState), nil
}

func (e *Executor) Get(id string) (Snapshot, error) {
	e.mu.RLock()
	defer e.mu.RUnlock()
	machine, err := e.findLocked(id)
	if err != nil {
		return Snapshot{}, err
	}
	return machine.Snapshot(), nil
}

func (e *Executor) Delete(id string) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	if _, exists := e.machines[id]; !exists {
		return ErrInstanceNotFound
	}
	delete(e.machines, id)
	return nil
}

func (e *Executor) Restart(id string) (Snapshot, error) {
	e.mu.Lock()
	defer e.mu.Unlock()

	if _, err := e.findLocked(id); err != nil {
		return Snapshot{}, err
	}

	// Сначала создаём новый экземпляр. При ошибке старый остаётся открытым.
	machine, err := e.createLocked()
	if err != nil {
		return Snapshot{}, err
	}

	// Удаляем ссылку на старую машину, сохраняя ID для ответа 410.
	// GC освободит машину и её карты, когда на них не останется ссылок.
	e.machines[id] = nil

	return machine.Snapshot(), nil
}
