package main

import (
	_ "embed"
	"log"
	"net/http"
	"time"
)

const defaultSchema = `1:login:2
2:show:2
2:logout:1`

//go:embed index.html
var indexHTML []byte

func main() {
	executor, err := NewExecutor(defaultSchema)
	if err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle("/api/", routes(executor))
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write(indexHTML)
	})
	mux.Handle("GET /web/", http.StripPrefix("/web", http.FileServer(http.Dir("../web/dist"))))
	mux.Handle("GET /web2/", http.StripPrefix("/web2", http.FileServer(http.Dir("../web2/dist"))))

	server := &http.Server{
		Addr: ":8080", Handler: mux,
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 15 * time.Second,
	}
	log.Println("Server: http://localhost:8080")
	log.Fatal(server.ListenAndServe())
}
