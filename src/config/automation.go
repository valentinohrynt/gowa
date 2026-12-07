package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Automation contains the operator-facing behavior settings. Service credentials,
// network listeners and database settings come from the deployment configuration.
type Automation struct {
	AutoMarkRead                bool   `json:"auto_mark_read"`
	AutoReply                   string `json:"auto_reply"`
	AutoRejectCall              bool   `json:"auto_reject_call"`
	AutoDownloadMedia           bool   `json:"auto_download_media"`
	IgnoreStatusMedia           bool   `json:"ignore_status_media"`
	AccountValidation           bool   `json:"account_validation"`
	PresenceOnConnect           string `json:"presence_on_connect"`
	WebhookAllDeviceReceipts    bool   `json:"webhook_all_device_receipts"`
	WebhookDeviceMergeGlobal    bool   `json:"webhook_device_merge_global"`
	PresencePulseEnabled        bool   `json:"presence_pulse_enabled"`
	PresencePulseInterval       string `json:"presence_pulse_interval"`
	PresencePulseDuration       string `json:"presence_pulse_duration"`
	FullHistorySync             bool   `json:"full_history_sync"`
	FullHistoryDays             uint32 `json:"full_history_days"`
	FullHistorySizeMB           uint32 `json:"full_history_size_mb"`
	ChatwootEnabled             bool   `json:"chatwoot_enabled"`
	MCPEnabled                  bool   `json:"mcp_enabled"`
	ChatwootForwardRESTSends    bool   `json:"chatwoot_forward_rest_sends"`
	ChatwootForwardEdits        bool   `json:"chatwoot_forward_edits"`
	ChatwootForwardDeletes      bool   `json:"chatwoot_forward_deletes"`
	ChatwootMessageRead         bool   `json:"chatwoot_message_read"`
	ChatwootMessageDelete       bool   `json:"chatwoot_message_delete"`
	ChatwootRevokeOnDelete      bool   `json:"chatwoot_revoke_on_delete"`
	ChatwootSignMsg             bool   `json:"chatwoot_sign_msg"`
	ChatwootSignDelimiter       string `json:"chatwoot_sign_delimiter"`
	ChatwootReopenConversation  bool   `json:"chatwoot_reopen_conversation"`
	ChatwootConversationPending bool   `json:"chatwoot_conversation_pending"`
	ChatwootEvents              string `json:"chatwoot_events"`
	ChatwootIgnoreJids          string `json:"chatwoot_ignore_jids"`
	WhatsappWebhookEvents       string `json:"webhook_events"`
	WhatsappWebhookIgnoreJids   string `json:"webhook_ignore_jids"`
}

// AutomationState shows saved values and the settings in effect on this process.
type AutomationState struct {
	Saved  Automation `json:"saved"`
	Active Automation `json:"active"`
}

type AutomationStore struct {
	path      string
	defaults  Automation
	atStartup Automation
	mu        sync.Mutex
	overrides map[string]json.RawMessage
	state     atomic.Pointer[AutomationState]
}

var automationStore atomic.Pointer[AutomationStore]

func automationDefaults() Automation {
	return Automation{
		AutoMarkRead: WhatsappAutoMarkRead, AutoReply: WhatsappAutoReplyMessage,
		AutoRejectCall: WhatsappAutoRejectCall, AutoDownloadMedia: WhatsappAutoDownloadMedia,
		IgnoreStatusMedia: WhatsappIgnoreStatusMedia, AccountValidation: WhatsappAccountValidation,
		PresenceOnConnect:        WhatsappPresenceOnConnect,
		WebhookAllDeviceReceipts: WhatsappWebhookAllDeviceReceipts,
		WebhookDeviceMergeGlobal: WhatsappWebhookDeviceMergeGlobal,
		PresencePulseEnabled:     WhatsappPresencePulseEnabled,
		PresencePulseInterval:    WhatsappPresencePulseInterval.String(),
		PresencePulseDuration:    WhatsappPresencePulseDuration.String(),
		FullHistorySync:          WhatsappFullHistorySync, FullHistoryDays: WhatsappFullHistoryDays,
		FullHistorySizeMB: WhatsappFullHistorySizeMB,
		ChatwootEnabled:   ChatwootEnabled, MCPEnabled: McpEnabled,
		ChatwootForwardRESTSends:    ChatwootForwardRESTSends,
		ChatwootForwardEdits:        ChatwootForwardEdits,
		ChatwootForwardDeletes:      ChatwootForwardDeletes,
		ChatwootMessageRead:         ChatwootMessageRead,
		ChatwootMessageDelete:       ChatwootMessageDelete,
		ChatwootRevokeOnDelete:      ChatwootRevokeOnDelete,
		ChatwootSignMsg:             ChatwootSignMsg,
		ChatwootSignDelimiter:       ChatwootSignDelimiter,
		ChatwootReopenConversation:  ChatwootReopenConversation,
		ChatwootConversationPending: ChatwootConversationPending,
		ChatwootEvents:              strings.Join(ChatwootEvents, ","),
		ChatwootIgnoreJids:          strings.Join(ChatwootIgnoreJids, ","),
		WhatsappWebhookEvents:       strings.Join(WhatsappWebhookEvents, ","),
		WhatsappWebhookIgnoreJids:   strings.Join(WhatsappWebhookIgnoreJids, ","),
	}
}

// ActiveAutomation is safe to read from event handlers as the dashboard saves updates.
func ActiveAutomation() Automation {
	if store := automationStore.Load(); store != nil {
		return store.State().Active
	}
	return automationDefaults()
}

// AutomationList parses the comma-separated event names or JIDs shown in Settings.
func AutomationList(value string) []string {
	var result []string
	for entry := range strings.SplitSeq(value, ",") {
		if entry = strings.TrimSpace(entry); entry != "" {
			result = append(result, entry)
		}
	}
	return result
}

// InitAutomation must run after deployment configuration and before workers start.
func InitAutomation(path string) (*AutomationStore, error) {
	store, err := newAutomationStore(path, automationDefaults())
	if err != nil {
		return nil, err
	}
	initial := store.State().Active
	WhatsappPresencePulseEnabled = initial.PresencePulseEnabled
	WhatsappPresencePulseInterval, _ = time.ParseDuration(initial.PresencePulseInterval)
	WhatsappPresencePulseDuration, _ = time.ParseDuration(initial.PresencePulseDuration)
	WhatsappFullHistorySync = initial.FullHistorySync
	WhatsappFullHistoryDays = initial.FullHistoryDays
	WhatsappFullHistorySizeMB = initial.FullHistorySizeMB
	ChatwootEnabled = initial.ChatwootEnabled
	McpEnabled = initial.MCPEnabled
	automationStore.Store(store)
	return store, nil
}

func newAutomationStore(path string, defaults Automation) (*AutomationStore, error) {
	store := &AutomationStore{path: path, defaults: defaults, overrides: make(map[string]json.RawMessage)}
	data, err := os.ReadFile(path)
	switch {
	case err == nil:
		if err := json.Unmarshal(data, &store.overrides); err != nil || store.overrides == nil {
			return nil, errors.New("invalid automation settings file")
		}
	case !errors.Is(err, os.ErrNotExist):
		return nil, err
	}
	settings, err := store.resolve(store.overrides)
	if err != nil {
		return nil, err
	}
	store.atStartup = settings
	store.state.Store(&AutomationState{Saved: settings, Active: settings})
	return store, nil
}

func (s *AutomationStore) State() AutomationState {
	return *s.state.Load()
}

// Update merges only fields in the request. A null field restores its deployment default.
func (s *AutomationStore) Update(patch map[string]json.RawMessage) (AutomationState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	next := maps.Clone(s.overrides)
	// Validate keys even when their value is null.
	if _, err := s.resolve(patch); err != nil {
		return AutomationState{}, err
	}
	for key, value := range patch {
		if bytes.Equal(value, []byte("null")) {
			delete(next, key)
		} else {
			next[key] = value
		}
	}
	return s.save(next)
}

func (s *AutomationStore) Reset() (AutomationState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.save(make(map[string]json.RawMessage))
}

type InvalidAutomationError struct{ Message string }

func (e *InvalidAutomationError) Error() string { return e.Message }

func (s *AutomationStore) resolve(overrides map[string]json.RawMessage) (Automation, error) {
	settings := s.defaults
	encoded, err := json.Marshal(overrides)
	if err != nil {
		return settings, err
	}
	decoder := json.NewDecoder(bytes.NewReader(encoded))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&settings); err != nil {
		return settings, &InvalidAutomationError{Message: err.Error()}
	}
	if len(settings.AutoReply) > 16384 {
		return settings, &InvalidAutomationError{Message: "Auto-reply text is limited to 16,384 bytes"}
	}
	if _, ok := overrides["presence_on_connect"]; ok {
		switch settings.PresenceOnConnect {
		case "available", "unavailable", "none":
		default:
			return settings, &InvalidAutomationError{Message: "Presence on connect must be available, unavailable or none"}
		}
	}
	for _, duration := range []struct{ name, value string }{
		{"Presence pulse interval", settings.PresencePulseInterval},
		{"Presence pulse duration", settings.PresencePulseDuration},
	} {
		if parsed, err := time.ParseDuration(duration.value); err != nil || parsed <= 0 {
			return settings, &InvalidAutomationError{Message: duration.name + " must be a positive duration, such as 5m or 24h"}
		}
	}
	if settings.FullHistoryDays == 0 || settings.FullHistorySizeMB == 0 {
		return settings, &InvalidAutomationError{Message: "Full history limits must be at least 1"}
	}
	return settings, nil
}

func (s *AutomationStore) save(overrides map[string]json.RawMessage) (AutomationState, error) {
	saved, err := s.resolve(overrides)
	if err != nil {
		return AutomationState{}, err
	}
	data, err := json.MarshalIndent(overrides, "", "  ")
	if err != nil {
		return AutomationState{}, err
	}
	if err := writeAutomationFile(s.path, data); err != nil {
		return AutomationState{}, fmt.Errorf("save automation settings: %w", err)
	}
	active := saved
	active.PresencePulseEnabled = s.atStartup.PresencePulseEnabled
	active.PresencePulseInterval = s.atStartup.PresencePulseInterval
	active.PresencePulseDuration = s.atStartup.PresencePulseDuration
	active.FullHistorySync = s.atStartup.FullHistorySync
	active.FullHistoryDays = s.atStartup.FullHistoryDays
	active.FullHistorySizeMB = s.atStartup.FullHistorySizeMB
	active.ChatwootEnabled = s.atStartup.ChatwootEnabled
	active.MCPEnabled = s.atStartup.MCPEnabled
	state := AutomationState{Saved: saved, Active: active}
	s.overrides = overrides
	s.state.Store(&state)
	return state, nil
}

func writeAutomationFile(path string, data []byte) error {
	file, err := os.CreateTemp(filepath.Dir(path), ".automation-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, writeErr := file.Write(data)
	closeErr := file.Close()
	if err := errors.Join(writeErr, closeErr); err != nil {
		return err
	}
	return os.Rename(file.Name(), path)
}
