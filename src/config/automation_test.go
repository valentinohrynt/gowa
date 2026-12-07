package config

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestAutomationPersistsPatchesAndRestarts(t *testing.T) {
	path := filepath.Join(t.TempDir(), "automation.json")
	defaults := automationDefaults()
	store, err := newAutomationStore(path, defaults)
	if err != nil {
		t.Fatal(err)
	}
	state, err := store.Update(map[string]json.RawMessage{
		"auto_mark_read": []byte("true"), "auto_download_media": []byte("false"),
		"auto_reply": []byte(`"First line\nSecond line"`), "mcp_enabled": []byte("false"),
	})
	if err != nil {
		t.Fatal(err)
	}
	if !state.Active.AutoMarkRead || state.Active.AutoDownloadMedia || state.Active.AutoReply != "First line\nSecond line" {
		t.Fatalf("live controls did not update: %+v", state.Active)
	}
	if state.Saved.MCPEnabled || state.Active.MCPEnabled != defaults.MCPEnabled {
		t.Fatalf("startup setting should be saved without taking effect yet: %+v", state)
	}
	state, err = store.Update(map[string]json.RawMessage{"auto_mark_read": []byte("null")})
	if err != nil || state.Saved.AutoMarkRead != defaults.AutoMarkRead || state.Saved.AutoDownloadMedia {
		t.Fatalf("reset should affect only the requested setting: %+v, %v", state, err)
	}
	defaults.PresenceOnConnect = "none"
	reloaded, err := newAutomationStore(path, defaults)
	if err != nil {
		t.Fatal(err)
	}
	if state := reloaded.State(); state.Saved != state.Active || state.Active.MCPEnabled || state.Active.PresenceOnConnect != "none" {
		t.Fatalf("restart should activate the saved settings and use the current defaults: %+v", state)
	}
	reset, err := reloaded.Reset()
	if err != nil || reset.Saved != defaults || reset.Active.MCPEnabled {
		t.Fatalf("reset should restore defaults while preserving startup-only active settings: %+v, %v", reset, err)
	}
}

func TestAutomationRejectsInvalidAndFailedWrites(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "automation.json")
	store, err := newAutomationStore(path, automationDefaults())
	if err != nil {
		t.Fatal(err)
	}
	initial := store.State()
	for key, value := range map[string]string{
		"presence_pulse_interval": `"0s"`, "presence_on_connect": `"invisible"`,
		"auto_reject_call": `"true"`, "full_history_days": "0", "app_basic_auth": `"user:password"`,
	} {
		_, err := store.Update(map[string]json.RawMessage{key: []byte(value)})
		if !errors.As(err, new(*InvalidAutomationError)) || store.State() != initial {
			t.Fatalf("%s should fail validation and preserve active settings: %v", key, err)
		}
	}
	if err := os.Mkdir(path, 0700); err != nil {
		t.Fatal(err)
	}
	_, err = store.Update(map[string]json.RawMessage{"auto_mark_read": []byte("true")})
	if err == nil || store.State() != initial {
		t.Fatalf("a failed write must preserve active settings: %v", err)
	}
}
