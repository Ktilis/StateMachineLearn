package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
)

const maxBody = 512 * 1024

type API struct {
	executor *Executor
}

type ApiError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	Line    int    `json:"line,omitempty"`
}

func routes(executor *Executor) http.Handler {
	api := &API{executor: executor}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", api.health)
	mux.HandleFunc("GET /api/schema", api.getSchema)
	mux.HandleFunc("POST /api/schema", api.publishSchema)
	mux.HandleFunc("POST /api/instances", api.create)
	mux.HandleFunc("GET /api/instances/{id}", api.get)
	mux.HandleFunc("POST /api/instances/{id}/events", api.event)
	mux.HandleFunc("POST /api/instances/{id}/restart", api.restart)
	mux.HandleFunc("DELETE /api/instances/{id}", api.delete)
	return cors(limitBody(mux))
}

func (a *API) health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, map[string]string{"status": "ok"})
}

func (a *API) getSchema(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, 200, a.executor.Schema())
}

func (a *API) publishSchema(w http.ResponseWriter, r *http.Request) {
	var source string
	switch mediaType(r) {
	case "application/json":
		if !decodeFields(w, r, map[string]*string{"source": &source}) {
			return
		}
	case "multipart/form-data":
		if err := r.ParseMultipartForm(maxBody); err != nil {
			writeError(w, 400, "INVALID_SCHEMA", "Некорректный файл схемы", 0)
			return
		}
		defer r.MultipartForm.RemoveAll()
		file, _, err := r.FormFile("file")
		if err != nil {
			writeError(w, 400, "INVALID_SCHEMA", "Не найден файл схемы", 0)
			return
		}
		defer file.Close()
		data, err := io.ReadAll(io.LimitReader(file, MaxSchema+1))
		if err != nil {
			writeError(w, 400, "INVALID_SCHEMA", "Не удалось прочитать файл", 0)
			return
		}
		source = string(data)
	default:
		writeError(w, 415, "UNSUPPORTED_MEDIA_TYPE", "Ожидается JSON или multipart/form-data", 0)
		return
	}
	result, err := a.executor.Reload(source)
	respond(w, 200, result, err)
}

func (a *API) create(w http.ResponseWriter, r *http.Request) {
	result, err := a.executor.Create()
	respond(w, 201, result, err)
}

func (a *API) get(w http.ResponseWriter, r *http.Request) {
	result, err := a.executor.Get(r.PathValue("id"))
	respond(w, 200, result, err)
}

func (a *API) event(w http.ResponseWriter, r *http.Request) {
	if mediaType(r) != "application/json" {
		writeError(w, 415, "UNSUPPORTED_MEDIA_TYPE", "Ожидается application/json", 0)
		return
	}
	var event, currentState string
	if !decodeFields(w, r, map[string]*string{"event": &event, "currentState": &currentState}) {
		return
	}
	result, err := a.executor.Work(r.PathValue("id"), event, currentState)
	status := 200
	if result.Status == "Illegal" {
		status = 422
	}
	respond(w, status, result, err)
}

func (a *API) restart(w http.ResponseWriter, r *http.Request) {
	result, err := a.executor.Restart(r.PathValue("id"))
	respond(w, 201, result, err)
}

func (a *API) delete(w http.ResponseWriter, r *http.Request) {
	if err := a.executor.Delete(r.PathValue("id")); err != nil {
		writeDomainError(w, err)
		return
	}
	w.WriteHeader(204)
}

// Отсутствующие поля остаются пустыми. Явный null и другие типы недопустимы.
func decodeFields(w http.ResponseWriter, r *http.Request, fields map[string]*string) bool {
	var object map[string]json.RawMessage
	data, err := io.ReadAll(r.Body)
	valid := err == nil && json.Unmarshal(data, &object) == nil && object != nil
	for key, out := range fields {
		if raw, ok := object[key]; ok && (bytes.Equal(raw, []byte("null")) || json.Unmarshal(raw, out) != nil) {
			valid = false
			break
		}
	}
	if !valid {
		writeError(w, 400, "INVALID_JSON", "Некорректный JSON запроса", 0)
	}
	return valid
}

func mediaType(r *http.Request) string {
	value, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	return value
}

// CORS: разрешаем запросы браузеров с любого origin.
func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")

		if r.Method == http.MethodOptions {
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
			w.Header().Add("Vary", "Access-Control-Request-Headers")
			if headers := r.Header.Get("Access-Control-Request-Headers"); headers != "" {
				w.Header().Set("Access-Control-Allow-Headers", headers)
			}
			w.WriteHeader(http.StatusNoContent)
			return
		}

		next.ServeHTTP(w, r)
	})
}

// Middleware: общий лимит тела для всех запросов.
func limitBody(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		limited := http.MaxBytesReader(w, r.Body, maxBody)
		defer limited.Close()
		body, err := io.ReadAll(limited)
		if err != nil {
			var limit *http.MaxBytesError
			if errors.As(err, &limit) {
				writeError(w, 413, "HTTP_ERROR", "Размер тела запроса превышает 512 КиБ", 0)
			} else {
				writeError(w, 400, "HTTP_ERROR", "Не удалось прочитать запрос", 0)
			}
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		next.ServeHTTP(w, r)
	})
}

// Переводим ошибки бизнес-логики в HTTP-коды и JSON.
func respond(w http.ResponseWriter, status int, value any, err error) {
	if err != nil {
		writeDomainError(w, err)
		return
	}
	writeJSON(w, status, value)
}

func writeDomainError(w http.ResponseWriter, err error) {
	var schemaErr *SchemaError
	switch {
	case errors.As(err, &schemaErr):
		writeError(w, 400, "INVALID_SCHEMA", schemaErr.Error(), schemaErr.Line)
	case errors.Is(err, ErrInstanceNotFound):
		writeError(w, 404, "INSTANCE_NOT_FOUND", err.Error(), 0)
	case errors.Is(err, ErrInstanceClosed):
		writeError(w, 410, "INSTANCE_CLOSED", err.Error(), 0)
	default:
		log.Print(err)
		writeError(w, 500, "INTERNAL_ERROR", "Внутренняя ошибка сервера", 0)
	}
}

func writeError(w http.ResponseWriter, status int, code, message string, line int) {
	writeJSON(w, status, ApiError{Code: code, Message: message, Line: line})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		log.Print(err)
	}
}
