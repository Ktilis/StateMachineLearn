package machine

import (
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
)

func mustCreate(t *testing.T, r *Registry) Snapshot {
	t.Helper()
	s, err := r.Create()
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestIndependentClientsAndIllegal(t *testing.T) {
	r := NewRegistry()
	a, b := mustCreate(t, r), mustCreate(t, r)
	if a.ID == b.ID {
		t.Fatal("client IDs must differ")
	}
	result, err := r.Work(a.ID, " login ")
	if err != nil || result.Status != "ok" || result.Instance.CurrentState != "2" || result.Instance.Revision != 1 {
		t.Fatalf("login: %+v, %v", result, err)
	}
	other, _ := r.Get(b.ID)
	if other.CurrentState != "1" || other.Revision != 0 {
		t.Fatal("client B changed")
	}
	for _, event := range []string{"logout", "unknown", "", "LOGIN"} {
		result, err := r.Work(b.ID, event)
		if err != nil || result.Status != "Illegal" || result.Instance.CurrentState != "1" || result.Instance.Revision != 0 {
			t.Fatalf("illegal %q: %+v %v", event, result, err)
		}
	}
	loop, err := r.Work(a.ID, "show")
	if err != nil || loop.Status != "ok" || loop.PreviousState != "2" || loop.Instance.CurrentState != "2" || loop.Instance.Revision != 2 {
		t.Fatalf("loop: %+v %v", loop, err)
	}
}

func TestPrototypeClonesFullGraphAndFreshRuntime(t *testing.T) {
	r := NewRegistry()
	a, b := mustCreate(t, r), mustCreate(t, r)
	ma, _ := r.lookup(a.ID)
	mb, _ := r.lookup(b.ID)
	ma.definition.states["1"].transitions["login"] = "changed"
	if mb.definition.states["1"].transitions["login"] != "2" {
		t.Fatal("clones share transition map")
	}
	if r.current.Load().definition.states["1"].transitions["login"] != "2" {
		t.Fatal("clone corrupted prototype")
	}
	if ma.definition == mb.definition || ma == mb {
		t.Fatal("instances share identity")
	}
	if !ma.mu.TryLock() {
		t.Fatal("new mutex locked")
	}
	if !mb.mu.TryLock() {
		t.Fatal("mutex shared between instances")
	}
	mb.mu.Unlock()
	ma.mu.Unlock()
}

func TestPublicationPinsExistingProcesses(t *testing.T) {
	r := NewRegistry()
	a := mustCreate(t, r)
	newSchema, err := r.Reload("1:login:3\n3:logout:1")
	if err != nil || newSchema.Version != 2 {
		t.Fatalf("publish: %+v %v", newSchema, err)
	}
	b := mustCreate(t, r)
	oldResult, _ := r.Work(a.ID, "login")
	newResult, _ := r.Work(b.ID, "login")
	if oldResult.Instance.CurrentState != "2" || oldResult.Instance.SchemaVersion != 1 {
		t.Fatal("old process changed schema")
	}
	if newResult.Instance.CurrentState != "3" || newResult.Instance.SchemaVersion != 2 {
		t.Fatal("new process did not get new schema")
	}
	if _, err := r.Reload("2:bad:3"); err == nil {
		t.Fatal("invalid publication succeeded")
	}
	if r.CurrentSchema().Version != 2 {
		t.Fatal("failed upload changed current version")
	}
	newA, err := r.Restart(a.ID)
	if err != nil || newA.ID == a.ID || newA.CurrentState != "1" || newA.Revision != 0 || newA.SchemaVersion != 2 {
		t.Fatalf("restart: %+v %v", newA, err)
	}
	if _, err := r.Work(a.ID, "logout"); !errors.Is(err, ErrClosed) {
		t.Fatalf("late old event: %v", err)
	}
	if _, err := r.Get(a.ID); !errors.Is(err, ErrClosed) {
		t.Fatalf("closed get: %v", err)
	}
	bAfter, _ := r.Get(b.ID)
	if bAfter.CurrentState != "3" {
		t.Fatal("restarting A changed B")
	}
}

func TestConcurrentEventsAreSerialized(t *testing.T) {
	r := NewRegistry()
	r.Reload("1:tick:1")
	a, b := mustCreate(t, r), mustCreate(t, r)
	const workers = 16
	const perWorker = 30
	var wg sync.WaitGroup
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := 0; j < perWorker; j++ {
				if result, err := r.Work(a.ID, "tick"); err != nil || result.Status != "ok" {
					t.Errorf("work: %v %v", result, err)
					return
				}
			}
		}()
	}
	wg.Wait()
	snapshot, _ := r.Get(a.ID)
	if snapshot.Revision != workers*perWorker {
		t.Fatalf("lost events: %d", snapshot.Revision)
	}
	other, _ := r.Get(b.ID)
	if other.Revision != 0 {
		t.Fatal("another client revision changed")
	}
}

func TestConcurrentLoginOnlyOneAccepted(t *testing.T) {
	r := NewRegistry()
	a := mustCreate(t, r)
	var accepted atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 32; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			result, err := r.Work(a.ID, "login")
			if err != nil {
				t.Error(err)
				return
			}
			if result.Status == "ok" {
				accepted.Add(1)
			}
		}()
	}
	wg.Wait()
	if accepted.Load() != 1 {
		t.Fatalf("login accepted %d times", accepted.Load())
	}
}

func TestConcurrentPublishCreateAndExecute(t *testing.T) {
	r := NewRegistry()
	r.Reload("1:tick:1")
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(worker int) {
			defer wg.Done()
			for j := 0; j < 20; j++ {
				if worker%2 == 0 {
					if _, err := r.Reload(fmt.Sprintf("1:tick:1\n1:jump:state-%d-%d", worker, j)); err != nil {
						t.Error(err)
						return
					}
				} else {
					a, err := r.Create()
					if err != nil {
						t.Error(err)
						return
					}
					res, err := r.Work(a.ID, "tick")
					if err != nil || res.Status != "ok" || res.Instance.SchemaVersion != a.SchemaVersion {
						t.Errorf("mixed schema: %+v %v", res, err)
						return
					}
					if res.Instance.Schema.Version != res.Instance.SchemaVersion {
						t.Error("inconsistent snapshot version")
						return
					}
				}
			}
		}(i)
	}
	wg.Wait()
	if r.CurrentSchema().Version != 82 {
		t.Fatalf("lost successful publication: version=%d", r.CurrentSchema().Version)
	}
}

func TestConcurrentRestartAndEvents(t *testing.T) {
	r := NewRegistry()
	r.Reload("1:tick:1")
	a := mustCreate(t, r)
	var wg sync.WaitGroup
	var successes atomic.Int32
	replacements := make(chan Snapshot, 8)
	for i := 0; i < 24; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			if i%3 == 0 {
				next, err := r.Restart(a.ID)
				if err == nil {
					successes.Add(1)
					replacements <- next
				} else if !errors.Is(err, ErrClosed) {
					t.Error(err)
				}
			} else {
				_, err := r.Work(a.ID, "tick")
				if err != nil && !errors.Is(err, ErrClosed) {
					t.Error(err)
				}
			}
		}(i)
	}
	wg.Wait()
	close(replacements)
	if successes.Load() != 1 {
		t.Fatalf("restart successes=%d", successes.Load())
	}
	for next := range replacements {
		actual, err := r.Get(next.ID)
		if err != nil || actual.Revision != 0 {
			t.Fatalf("late event reached new process: %+v %v", actual, err)
		}
	}
}

func TestMissingAndDeletedInstances(t *testing.T) {
	r := NewRegistry()
	if _, err := r.Get("missing"); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	if _, err := r.Work("missing", "login"); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	if _, err := r.Restart("missing"); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	a := mustCreate(t, r)
	if err := r.Delete(a.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := r.Get(a.ID); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
}

func TestNewRegistryResetsAllMemory(t *testing.T) {
	old := NewRegistry()
	a := mustCreate(t, old)
	old.Reload("1:next:3")
	fresh := NewRegistry()
	if fresh.CurrentSchema().Version != 1 || fresh.CurrentSchema().Source != DefaultSource {
		t.Fatal("state persisted across server registries")
	}
	if _, err := fresh.Get(a.ID); !errors.Is(err, ErrNotFound) {
		t.Fatal("old client survived new server")
	}
}
