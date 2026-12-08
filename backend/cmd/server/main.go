package main

import (
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"state-machine/backend/internal/httpapi"
	"state-machine/backend/internal/machine"
)

func main() {
	if len(os.Args) == 2 && os.Args[1] == "healthcheck" {
		port := os.Getenv("PORT")
		if port == "" {
			port = "8080"
		}
		client := &http.Client{Timeout: 2 * time.Second}
		response, err := client.Get("http://127.0.0.1:" + port + "/api/health")
		if err != nil {
			os.Exit(1)
		}
		response.Body.Close()
		if response.StatusCode != http.StatusOK {
			os.Exit(1)
		}
		return
	}
	address := os.Getenv("LISTEN_ADDR")
	if address == "" {
		port := os.Getenv("PORT")
		if port == "" {
			port = "8080"
		}
		address = ":" + port
	}
	frontend := os.Getenv("FRONTEND_DIR")
	if frontend == "" {
		frontend = "../web/dist"
	}
	app := httpapi.New(machine.NewRegistry(), frontend)
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	defer signal.Stop(stop)
	go func() {
		<-stop
		if err := app.ShutdownWithTimeout(5 * time.Second); err != nil {
			log.Printf("shutdown: %v", err)
		}
	}()
	log.Printf("State Machine listening on %s; storage: RAM; initial state: 1", address)
	if err := app.Listen(address); err != nil {
		log.Fatal(err)
	}
}
