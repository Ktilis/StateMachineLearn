package httpapi

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/recover"
	"state-machine/backend/internal/machine"
)

type apiError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	Line    int    `json:"line,omitempty"`
}

func respondError(c *fiber.Ctx, err error) error {
	var validation *machine.ValidationError
	switch {
	case errors.As(err, &validation):
		return c.Status(fiber.StatusBadRequest).JSON(apiError{Code: "INVALID_SCHEMA", Message: validation.Error(), Line: validation.Line})
	case errors.Is(err, machine.ErrNotFound):
		return c.Status(fiber.StatusNotFound).JSON(apiError{Code: "INSTANCE_NOT_FOUND", Message: err.Error()})
	case errors.Is(err, machine.ErrClosed):
		return c.Status(fiber.StatusGone).JSON(apiError{Code: "INSTANCE_CLOSED", Message: err.Error()})
	default:
		return c.Status(fiber.StatusInternalServerError).JSON(apiError{Code: "INTERNAL_ERROR", Message: "Внутренняя ошибка сервера"})
	}
}

func New(registry *machine.Registry, frontendDir string) *fiber.App {
	app := fiber.New(fiber.Config{
		AppName: "State Machine", DisableStartupMessage: true, Immutable: true,
		BodyLimit: 512 * 1024, ReadTimeout: 10 * time.Second, WriteTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second,
		ErrorHandler: func(c *fiber.Ctx, err error) error {
			var fe *fiber.Error
			if errors.As(err, &fe) {
				return c.Status(fe.Code).JSON(apiError{Code: "HTTP_ERROR", Message: fe.Message})
			}
			return respondError(c, err)
		},
	})
	app.Use(recover.New())
	app.Use(func(c *fiber.Ctx) error {
		c.Set("X-Content-Type-Options", "nosniff")
		if strings.HasPrefix(c.Path(), "/api/") {
			c.Set("Cache-Control", "no-store")
		}
		return c.Next()
	})
	app.Get("/api/health", func(c *fiber.Ctx) error { return c.JSON(fiber.Map{"status": "ok"}) })
	app.Get("/api/schema", func(c *fiber.Ctx) error { return c.JSON(registry.CurrentSchema()) })
	app.Post("/api/schema", func(c *fiber.Ctx) error {
		var source string
		contentType := strings.ToLower(c.Get(fiber.HeaderContentType))
		switch {
		case strings.HasPrefix(contentType, "multipart/form-data"):
			file, err := c.FormFile("file")
			if err != nil {
				return c.Status(400).JSON(apiError{Code: "INVALID_SCHEMA", Message: "Выберите TXT-файл схемы"})
			}
			if file.Size > machine.MaxSourceBytes {
				return c.Status(400).JSON(apiError{Code: "INVALID_SCHEMA", Message: "Размер схемы превышает 64 КиБ"})
			}
			reader, err := file.Open()
			if err != nil {
				return respondError(c, err)
			}
			defer reader.Close()
			data, err := io.ReadAll(io.LimitReader(reader, machine.MaxSourceBytes+1))
			if err != nil {
				return respondError(c, err)
			}
			source = string(data)
		case strings.HasPrefix(contentType, "application/json"):
			var body struct {
				Source string `json:"source"`
			}
			if err := c.BodyParser(&body); err != nil {
				return c.Status(400).JSON(apiError{Code: "INVALID_JSON", Message: "Некорректный JSON запроса"})
			}
			source = body.Source
		default:
			return c.Status(415).JSON(apiError{Code: "UNSUPPORTED_MEDIA_TYPE", Message: "Ожидается JSON или multipart/form-data"})
		}
		schema, err := registry.Reload(source)
		if err != nil {
			return respondError(c, err)
		}
		return c.JSON(schema)
	})
	app.Post("/api/instances", func(c *fiber.Ctx) error {
		instance, err := registry.Create()
		if err != nil {
			return respondError(c, err)
		}
		return c.Status(fiber.StatusCreated).JSON(instance)
	})
	app.Get("/api/instances/:id", func(c *fiber.Ctx) error {
		instance, err := registry.Get(c.Params("id"))
		if err != nil {
			return respondError(c, err)
		}
		return c.JSON(instance)
	})
	app.Post("/api/instances/:id/events", func(c *fiber.Ctx) error {
		if !strings.HasPrefix(strings.ToLower(c.Get(fiber.HeaderContentType)), "application/json") {
			return c.Status(415).JSON(apiError{Code: "UNSUPPORTED_MEDIA_TYPE", Message: "Ожидается application/json"})
		}
		var body struct {
			Event string `json:"event"`
		}
		if err := c.BodyParser(&body); err != nil {
			return c.Status(400).JSON(apiError{Code: "INVALID_JSON", Message: "Некорректный JSON запроса"})
		}
		result, err := registry.Work(c.Params("id"), body.Event)
		if err != nil {
			return respondError(c, err)
		}
		if result.Status == "Illegal" {
			return c.Status(fiber.StatusUnprocessableEntity).JSON(result)
		}
		return c.JSON(result)
	})
	app.Post("/api/instances/:id/restart", func(c *fiber.Ctx) error {
		instance, err := registry.Restart(c.Params("id"))
		if err != nil {
			return respondError(c, err)
		}
		return c.Status(fiber.StatusCreated).JSON(instance)
	})
	app.Delete("/api/instances/:id", func(c *fiber.Ctx) error {
		if err := registry.Delete(c.Params("id")); err != nil {
			return respondError(c, err)
		}
		return c.SendStatus(fiber.StatusNoContent)
	})
	app.All("/api/*", func(c *fiber.Ctx) error {
		return c.Status(404).JSON(apiError{Code: "NOT_FOUND", Message: "Маршрут API не найден"})
	})
	if frontendDir != "" {
		index := filepath.Join(frontendDir, "index.html")
		if _, err := os.Stat(index); err == nil {
			app.Static("/", frontendDir, fiber.Static{CacheDuration: -1})
			app.Get("/*", func(c *fiber.Ctx) error { return c.SendFile(index) })
		}
	}
	return app
}
