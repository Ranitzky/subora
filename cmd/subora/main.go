package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata"

	"github.com/ranitzky/subora/internal/app"
)

func main() {
	if err := run(); err != nil {
		slog.Error("Subora stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	syscall.Umask(0077)
	dir := os.Getenv("SUBORA_DATA")
	if dir == "" {
		dir = "data"
	}
	addr := os.Getenv("SUBORA_ADDR")
	if addr == "" {
		addr = "127.0.0.1:7676"
	}
	a, err := app.Open(dir, os.Getenv("SUBORA_BACKUPS"), os.Getenv("TRUSTED_PROXIES"))
	if err != nil {
		return err
	}
	defer a.Close()
	if len(os.Args) > 1 {
		if os.Args[1] != "reset-password" {
			return errors.New("unknown command")
		}
		fmt.Fprintln(os.Stderr, "Read new password from stdin (minimum 12 characters)")
		line, err := bufio.NewReader(os.Stdin).ReadString('\n')
		if err != nil {
			return err
		}
		return a.Reset(strings.TrimRight(line, "\r\n"))
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	srv := &http.Server{Addr: addr, Handler: a.Handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 60 * time.Second, WriteTimeout: 90 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32768}
	done := make(chan struct{})
	stopped := make(chan struct{})
	go func() { defer close(done); a.Run(ctx) }()
	go func() {
		defer close(stopped)
		<-ctx.Done()
		shutdown, stop := context.WithTimeout(context.Background(), 10*time.Second)
		defer stop()
		srv.Shutdown(shutdown)
	}()
	slog.Info("Subora listening", "address", addr)
	err = srv.ListenAndServe()
	cancel()
	<-stopped
	<-done
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}
