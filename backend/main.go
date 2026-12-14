package main

import (
	"log"
	"net/http"
	"time"
)

const defaultSchema = `1:login:2
2:show:2
2:logout:1`

func main() {
	executor, err := NewExecutor(defaultSchema)
	if err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle("/api/", routes(executor))
	mux.Handle("/", http.FileServer(http.Dir("../web/dist")))

	server := &http.Server{
		Addr: ":8080", Handler: mux,
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 15 * time.Second,
	}
	log.Println("Server: http://localhost:8080")
	log.Fatal(server.ListenAndServe())
}
