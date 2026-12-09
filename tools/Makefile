# Unified Makefile for GNOME Shell Extensions
#
# Usage:
#   make -f tools/Makefile              # Full local verify, package, and smoke check (default)
#   make -f tools/Makefile package      # Clean, compile schemas, and zip only (used by CI)
#   make -f tools/Makefile integration  # Compile schemas and run integration tests
#   make -f tools/Makefile install      # Verify, package, install, and enable locally
#
# Note: Run from the project root directory.

SHELL := /bin/bash
.DELETE_ON_ERROR:
MAKEFLAGS += --warn-undefined-variables
MAKEFLAGS += --no-builtin-rules

# ---------------------------
# Configuration
# ---------------------------

NPM := npm
JQ := jq
GLIB_COMPILE_SCHEMAS := glib-compile-schemas
ZIP := zip
GNOME_EXTENSIONS := gnome-extensions

METADATA := metadata.json
DIST_DIR := ./dist
SCHEMAS_DIR := schemas
SMOKE_TEST := ./tools/smoke-test

REQUIRED_FILES := metadata.json extension.js LICENSE
OPTIONAL_FILES := prefs.js stylesheet.css schemas src icons locale

BLUE := \033[1;34m
YELLOW := \033[1;33m
RED := \033[1;31m
NC := \033[0m

# Strict UUID validation pattern (prevents shell/option/path injection)
UUID_REGEX := ^[A-Za-z0-9_][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9._-]*$$

define log_info
printf '$(BLUE)[INFO]$(NC) %s\n' "$(1)"
endef

define log_warn
printf '$(YELLOW)[WARN]$(NC) %s\n' "$(1)"
endef

define log_error
printf '$(RED)[ERROR]$(NC) %s\n' "$(1)" >&2
endef

read_valid_uuid = uuid="$$($(JQ) -r '.uuid // empty' "$(METADATA)")"; if [[ ! "$$uuid" =~ $(UUID_REGEX) ]]; then $(call log_error,Invalid extension UUID in $(METADATA): $$uuid); exit 1; fi

# ---------------------------
# Targets
# ---------------------------

.PHONY: all check clean format format-check lint test integration schemas build package smoke zip install

all: zip

# Check required build commands and validate metadata UUID
check:
	@set -euo pipefail; \
	for cmd in $(NPM) $(JQ) $(GLIB_COMPILE_SCHEMAS) $(ZIP); do \
		command -v "$$cmd" >/dev/null 2>&1 || { $(call log_error,$$cmd is required but not installed.); exit 1; }; \
	done; \
	$(read_valid_uuid)

# Clean dist folder
clean:
	@$(call log_info,Clearing dist folder...)
	rm -rf "$(DIST_DIR)"

# Format code in-place (explicit mutating developer target)
format: check
	@$(call log_info,Formatting code...)
	$(NPM) run format

# Check code formatting without mutating files
format-check: check
	@$(call log_info,Checking code formatting...)
	$(NPM) run format:check

# Run linter (non-mutating)
lint: format-check
	@$(call log_info,Running lint...)
	$(NPM) run lint

# Run unit and fuzz tests
test: lint
	@$(call log_info,Running unit tests...)
	$(NPM) test
	@$(call log_info,Running fuzz tests...)
	$(NPM) run test:fuzz

# Run GJS / headless GNOME Shell compositor integration tests
integration: schemas
	@$(call log_info,Running integration tests...)
	$(NPM) run test:integration

# Validate and compile schemas
schemas: check
	@set -euo pipefail; \
	if [[ -d "$(SCHEMAS_DIR)" ]]; then \
		$(call log_info,Compiling schemas...); \
		$(GLIB_COMPILE_SCHEMAS) --strict "$(SCHEMAS_DIR)/"; \
	fi

# Prepare dist folder (packaging only)
build: clean schemas
	@$(call log_info,Preparing dist folder...)
	@set -euo pipefail; \
	mkdir -p "$(DIST_DIR)"; \
	for path in $(REQUIRED_FILES); do \
		if [[ -e "$$path" ]]; then \
			cp -r "$$path" "$(DIST_DIR)/$$path"; \
			$(call log_info,Copied $$path to $(DIST_DIR)/$$path); \
		else \
			$(call log_error,Required bundle path $$path does not exist.); \
			exit 1; \
		fi; \
	done; \
	for path in $(OPTIONAL_FILES); do \
		if [[ -e "$$path" ]]; then \
			cp -r "$$path" "$(DIST_DIR)/$$path"; \
			$(call log_info,Copied $$path to $(DIST_DIR)/$$path); \
		fi; \
	done

# Create zip package without re-running lint/test (used by CI)
package: build
	@$(call log_info,Creating zip package...)
	@set -euo pipefail; \
	$(read_valid_uuid); \
	zipname="$${uuid}.zip"; \
	(cd "$(DIST_DIR)" && rm -f schemas/gschemas.compiled && $(ZIP) -r "./$${zipname}" . -x "*.zip" "*.compiled" >/dev/null); \
	$(call log_info,Packaged as: $(DIST_DIR)/$${zipname})

# Run bundle smoke checks if ./tools/smoke-test is present
smoke: package
	@set -euo pipefail; \
	if [[ -x "$(SMOKE_TEST)" ]]; then \
		$(call log_info,Running bundle smoke checks...); \
		"$(SMOKE_TEST)" --check-bundle; \
	else \
		$(call log_info,Skipping smoke checks - $(SMOKE_TEST) not found); \
	fi

# Full local verification, packaging, and smoke check
zip: test smoke

# Install and enable extension locally
install: zip
	@set -euo pipefail; \
	command -v $(GNOME_EXTENSIONS) >/dev/null 2>&1 || { $(call log_error,$(GNOME_EXTENSIONS) is required for installation.); exit 1; }; \
	$(read_valid_uuid); \
	zip_path="$(DIST_DIR)/$${uuid}.zip"; \
	$(call log_info,Installing GNOME extension...); \
	$(GNOME_EXTENSIONS) install --force "$$zip_path"; \
	$(call log_info,Enabling GNOME extension...); \
	$(GNOME_EXTENSIONS) enable "$$uuid"; \
	$(call log_info,Build and install complete. Log out and back in to reload GNOME Shell.)
