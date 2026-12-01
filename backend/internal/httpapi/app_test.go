package httpapi

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v2"
	"state-machine/backend/internal/machine"
)

func request(t *testing.T, app *fiber.App, method, path, body, contentType string) (int, []byte) {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	res, err := app.Test(req, -1)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return res.StatusCode, data
}

func decode[T any](t *testing.T, data []byte) T {
	t.Helper()
	var result T
	if err := json.Unmarshal(data, &result); err != nil {
		t.Fatalf("decode %s: %v", string(data), err)
	}
	return result
}

func create(t *testing.T, app *fiber.App) machine.Snapshot {
	t.Helper()
	status, data := request(t, app, "POST", "/api/instances", "", "")
	if status != 201 {
		t.Fatalf("create: %d %s", status, data)
	}
	return decode[machine.Snapshot](t, data)
}

func publishJSON(t *testing.T, app *fiber.App, source string) (int, []byte) {
	t.Helper()
	body, _ := json.Marshal(map[string]string{"source": source})
	return request(t, app, "POST", "/api/schema", string(body), "application/json")
}

func TestHealthAndDefaultSchema(t *testing.T) {
	app := New(machine.NewRegistry(), "")
	status, data := request(t, app, "GET", "/api/health", "", "")
	if status != 200 || string(data) != "{\"status\":\"ok\"}" {
		t.Fatalf("health: %d %s", status, data)
	}
	status, data = request(t, app, "GET", "/api/schema", "", "")
	view := decode[machine.SchemaView](t, data)
	if status != 200 || view.InitialState != "1" || view.Version != 1 || len(view.States) != 2 {
		t.Fatalf("schema: %+v", view)
	}
	if view.Source != machine.DefaultSource {
		t.Fatalf("source: %s", view.Source)
	}
}

func TestHTTPClientIndependenceAndIllegal(t *testing.T) {
	app := New(machine.NewRegistry(), "")
	a, b := create(t, app), create(t, app)
	status, data := request(t, app, "POST", "/api/instances/"+a.ID+"/events", `{"event":"login"}`, "application/json")
	result := decode[machine.WorkResult](t, data)
	if status != 200 || result.Status != "ok" || result.Instance.CurrentState != "2" || result.Instance.Revision != 1 {
		t.Fatalf("login: %d %+v", status, result)
	}
	status, data = request(t, app, "GET", "/api/instances/"+b.ID, "", "")
	other := decode[machine.Snapshot](t, data)
	if status != 200 || other.CurrentState != "1" || other.Revision != 0 {
		t.Fatal("independent B changed")
	}
	status, data = request(t, app, "POST", "/api/instances/"+b.ID+"/events", `{"event":"logout"}`, "application/json")
	result = decode[machine.WorkResult](t, data)
	if status != 422 || result.Status != "Illegal" || result.Instance.CurrentState != "1" || result.Instance.Revision != 0 {
		t.Fatalf("illegal: %d %+v", status, result)
	}
	status, data = request(t, app, "POST", "/api/instances/"+a.ID+"/events", `{"event":"show"}`, "application/json")
	result = decode[machine.WorkResult](t, data)
	if status != 200 || result.Instance.CurrentState != "2" || result.Instance.Revision != 2 {
		t.Fatal("self loop failed")
	}
}

func TestHTTPPublishAndManualRestart(t *testing.T) {
	app := New(machine.NewRegistry(), "")
	a := create(t, app)
	status, data := publishJSON(t, app, "1:login:3\n3:logout:1")
	if status != 200 || decode[machine.SchemaView](t, data).Version != 2 {
		t.Fatalf("publish: %d %s", status, data)
	}
	b := create(t, app)
	if b.SchemaVersion != 2 || b.CurrentState != "1" {
		t.Fatal("new client not latest")
	}
	status, data = request(t, app, "POST", "/api/instances/"+a.ID+"/events", `{"event":"login"}`, "application/json")
	old := decode[machine.WorkResult](t, data)
	if status != 200 || old.Instance.CurrentState != "2" || old.Instance.SchemaVersion != 1 {
		t.Fatal("old process not pinned")
	}
	status, data = request(t, app, "POST", "/api/instances/"+a.ID+"/restart", "", "")
	next := decode[machine.Snapshot](t, data)
	if status != 201 || next.ID == a.ID || next.SchemaVersion != 2 || next.CurrentState != "1" || next.Revision != 0 {
		t.Fatalf("restart: %d %+v", status, next)
	}
	status, data = request(t, app, "POST", "/api/instances/"+a.ID+"/events", `{"event":"logout"}`, "application/json")
	if status != 410 || decode[apiError](t, data).Code != "INSTANCE_CLOSED" {
		t.Fatalf("late event: %d %s", status, data)
	}
	status, data = request(t, app, "GET", "/api/instances/"+b.ID, "", "")
	if status != 200 || decode[machine.Snapshot](t, data).CurrentState != "1" {
		t.Fatal("restart changed other client")
	}
}

func TestHTTPFileUpload(t *testing.T) {
	app := New(machine.NewRegistry(), "")
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	file, err := writer.CreateFormFile("file", "scheme.txt")
	if err != nil {
		t.Fatal(err)
	}
	io.WriteString(file, "\uFEFF1:finish:2\r\n")
	writer.Close()
	status, data := request(t, app, "POST", "/api/schema", body.String(), writer.FormDataContentType())
	schema := decode[machine.SchemaView](t, data)
	if status != 200 || schema.Version != 2 || len(schema.States) != 2 {
		t.Fatalf("upload: %d %s", status, data)
	}
	a := create(t, app)
	status, data = request(t, app, "POST", "/api/instances/"+a.ID+"/events", `{"event":"finish"}`, "application/json")
	terminal := decode[machine.WorkResult](t, data)
	if status != 200 || terminal.Instance.CurrentState != "2" || terminal.Instance.AvailableEvents == nil || len(terminal.Instance.AvailableEvents) != 0 {
		t.Fatalf("terminal: %+v", terminal)
	}
}

func TestHTTPInvalidUploadKeepsCurrentSchema(t *testing.T) {
	app := New(machine.NewRegistry(), "")
	status, data := publishJSON(t, app, "1:login:2\n1:login:3")
	problem := decode[apiError](t, data)
	if status != 400 || problem.Code != "INVALID_SCHEMA" || problem.Line != 2 {
		t.Fatalf("invalid: %d %+v", status, problem)
	}
	_, data = request(t, app, "GET", "/api/schema", "", "")
	if decode[machine.SchemaView](t, data).Version != 1 {
		t.Fatal("invalid upload changed version")
	}
	status, _ = publishJSON(t, app, strings.Repeat("x", machine.MaxSourceBytes+1))
	if status != 400 {
		t.Fatalf("source too large: %d", status)
	}
}

func TestHTTPTransportBodyLimit(t *testing.T) {
	app := New(machine.NewRegistry(), "")
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { done <- app.Listener(listener) }()
	t.Cleanup(func() { _ = app.ShutdownWithTimeout(time.Second); <-done })
	// Fiber's in-process App.Test reports a parser error for this boundary;
	// exercise an actual HTTP connection to verify its public 413 response.
	connection, err := net.DialTimeout("tcp", listener.Addr().String(), time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer connection.Close()
	_ = connection.SetDeadline(time.Now().Add(2 * time.Second))
	// Send only headers: the server must reject the declared length before
	// reading the body, without an in-flight upload obscuring its response.
	_, err = fmt.Fprintf(connection, "POST /api/schema HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: %d\r\nConnection: close\r\n\r\n", 513*1024)
	if err != nil {
		t.Fatal(err)
	}
	response, err := http.ReadResponse(bufio.NewReader(connection), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != 413 {
		t.Fatalf("request too large: %d", response.StatusCode)
	}
}

func TestHTTPBadRequests(t *testing.T) {
	app := New(machine.NewRegistry(), "")
	a := create(t, app)
	cases := []struct {
		name, method, path, body, contentType string
		status                                int
	}{
		{"bad schema JSON", "POST", "/api/schema", "{", "application/json", 400},
		{"schema content type", "POST", "/api/schema", "1:go:1", "text/plain", 415},
		{"missing file", "POST", "/api/schema", "", "multipart/form-data; boundary=test", 400},
		{"bad event JSON", "POST", "/api/instances/" + a.ID + "/events", "{", "application/json", 400},
		{"numeric event", "POST", "/api/instances/" + a.ID + "/events", `{"event":1}`, "application/json", 400},
		{"missing instance", "GET", "/api/instances/missing", "", "", 404},
		{"unknown route", "GET", "/api/not-real", "", "", 404},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			status, data := request(t, app, tc.method, tc.path, tc.body, tc.contentType)
			if status != tc.status {
				t.Fatalf("got %d want %d: %s", status, tc.status, data)
			}
			if decode[apiError](t, data).Code == "" {
				t.Fatal("missing structured error")
			}
		})
	}
	_, data := request(t, app, "GET", "/api/instances/"+a.ID, "", "")
	if decode[machine.Snapshot](t, data).Revision != 0 {
		t.Fatal("bad request changed process")
	}
}

func TestStaticFilesAndAPINotFound(t *testing.T) {
	directory := t.TempDir()
	if err := os.WriteFile(filepath.Join(directory, "index.html"), []byte("<!doctype html><title>State Machine</title>"), 0600); err != nil {
		t.Fatal(err)
	}
	app := New(machine.NewRegistry(), directory)
	status, data := request(t, app, "GET", "/", "", "")
	if status != 200 || !strings.Contains(string(data), "State Machine") {
		t.Fatalf("static: %d %s", status, data)
	}
	status, data = request(t, app, "GET", "/api/missing", "", "")
	if status != 404 || decode[apiError](t, data).Code != "NOT_FOUND" {
		t.Fatal("API fallback returned HTML")
	}
}

func TestDeleteInstance(t *testing.T) {
	app := New(machine.NewRegistry(), "")
	a := create(t, app)
	status, _ := request(t, app, "DELETE", "/api/instances/"+a.ID, "", "")
	if status != 204 {
		t.Fatal(status)
	}
	status, _ = request(t, app, "GET", "/api/instances/"+a.ID, "", "")
	if status != 404 {
		t.Fatal(status)
	}
}
