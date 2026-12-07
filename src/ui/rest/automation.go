package rest

import (
	"encoding/json"
	"errors"

	"github.com/aldinokemal/go-whatsapp-web-multidevice/config"
	"github.com/aldinokemal/go-whatsapp-web-multidevice/pkg/utils"
	"github.com/gofiber/fiber/v3"
	"github.com/sirupsen/logrus"
)

func InitRestAutomation(router fiber.Router, store *config.AutomationStore) {
	const path = "/app/automation"
	router.Get(path, func(c fiber.Ctx) error {
		return automationResponse(c, store.State(), nil)
	})
	router.Patch(path, func(c fiber.Ctx) error {
		if !c.Is("json") || len(c.Body()) > 64*1024 {
			return utils.ResponseError(c, "Provide a JSON settings object up to 64 KiB")
		}
		var patch map[string]json.RawMessage
		if err := json.Unmarshal(c.Body(), &patch); err != nil || len(patch) == 0 {
			return utils.ResponseError(c, "Provide a non-empty JSON settings object")
		}
		state, err := store.Update(patch)
		return automationResponse(c, state, err)
	})
	router.Delete(path, func(c fiber.Ctx) error {
		state, err := store.Reset()
		return automationResponse(c, state, err)
	})
}

func automationResponse(c fiber.Ctx, state config.AutomationState, err error) error {
	c.Set(fiber.HeaderCacheControl, "no-store")
	var invalid *config.InvalidAutomationError
	switch {
	case err == nil:
		return c.JSON(utils.ResponseData{Code: "SUCCESS", Message: "WhatsApp automation settings", Results: state})
	case errors.As(err, &invalid):
		return utils.ResponseError(c, invalid.Error())
	default:
		logrus.WithError(err).Error("Could not save WhatsApp automation settings")
		return c.Status(fiber.StatusInternalServerError).JSON(utils.ResponseData{
			Code: "AUTOMATION_SAVE_FAILED", Message: "Could not save settings to the storage directory",
		})
	}
}
