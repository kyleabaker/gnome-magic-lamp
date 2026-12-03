# Makefile for GNOME gnome-magic-lamp Windows Extension
#
# Usage:
#   make -f tools/Makefile          # Builds the zip package (default)
#   make -f tools/Makefile install  # Builds and installs the extension
#
# Note: This Makefile expects to be run from the project root directory.

SHELL := /bin/bash
.ONESHELL:
.DELETE_ON_ERROR:
MAKEFLAGS += --warn-undefined-variables
MAKEFLAGS += --no-builtin-rules

# ---------------------------
# Configuration
# ---------------------------

# Commands
NPM := npm
JQ := jq
GLIB_COMPILE_SCHEMAS := glib-compile-schemas
ZIP := zip
GNOME_EXTENSIONS := gnome-extensions

# Files and Directories
METADATA := metadata.json
DIST_DIR := ./dist
SCHEMAS_DIR := schemas
DIST_FILES := schemas src extension.js LICENSE metadata.json prefs.js
SMOKE_TEST := ./tools/smoke-test

# Colors for logging
BLUE := \033[1;34m
YELLOW := \033[1;33m
RED := \033[1;31m
NC := \033[0m

# Helper functions
define log_info
    echo -e "$(BLUE)[INFO]$(NC) $1"
endef

define log_warn
    echo -e "$(YELLOW)[WARN]$(NC) $1"
endef

define log_error
    echo -e "$(RED)[ERROR]$(NC) $1"
endef

# Read UUID from metadata.json (evaluated once when jq is available)
UUID := $(shell command -v $(JQ) >/dev/null 2>&1 && $(JQ) -er '.uuid' $(METADATA) 2>/dev/null)
ZIPNAME := $(UUID).zip
ZIP_PATH := $(DIST_DIR)/$(ZIPNAME)

# ---------------------------
# Targets
# ---------------------------

.PHONY: all check format lint test smoke schemas clean build zip install

all: zip

# Check required build commands and metadata UUID
check:
	@for cmd in $(NPM) $(JQ) $(GLIB_COMPILE_SCHEMAS) $(ZIP); do \
		command -v $$cmd >/dev/null 2>&1 || { $(call log_error,$$cmd is required but not installed.); exit 1; }; \
	done
	@[[ "$(UUID)" =~ ^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$$ ]] || { $(call log_error,Invalid UUID in $(METADATA): $(UUID)); exit 1; }

# Format code (explicitly mutates source files)
format: check
	@$(call log_info,Formatting code...)
	$(NPM) run format

# Lint code (non-mutating; includes prettier via eslint-plugin-prettier)
lint: check
	@$(call log_info,Running lint...)
	$(NPM) run lint

# Run unit and fuzz tests
test: lint
	@$(call log_info,Running tests...)
	$(NPM) test

# Run GNOME Shell / GJS / bundle smoke checks
smoke: zip
	@$(call log_info,Running smoke checks...)
	$(SMOKE_TEST) --check-bundle

# Compile schemas
schemas: check
	@if [ -d "$(SCHEMAS_DIR)" ]; then \
		$(call log_info,Compiling schemas...); \
		$(GLIB_COMPILE_SCHEMAS) --strict "$(SCHEMAS_DIR)/"; \
	fi

# Clean dist folder
clean:
	@$(call log_info,Clearing dist folder...)
	rm -rf "$(DIST_DIR)"

# Prepare dist folder
build: test schemas
	@$(call log_info,Preparing dist folder...)
	rm -rf "$(DIST_DIR)"
	mkdir -p "$(DIST_DIR)"
	@for path in $(DIST_FILES); do \
		if [ -e "$$path" ]; then \
			cp -r "$$path" "$(DIST_DIR)/$$path"; \
			$(call log_info,Copied $$path to $(DIST_DIR)/$$path); \
		else \
			$(call log_error,Required bundle path $$path does not exist.); \
			exit 1; \
		fi \
	done
	rm -f "$(DIST_DIR)/schemas/gschemas.compiled"

# Create zip package
zip: build
	@$(call log_info,Creating zip package...)
	(cd "$(DIST_DIR)" && $(ZIP) -r "$(ZIPNAME)" . -x "*.zip" "schemas/gschemas.compiled" >/dev/null)
	@$(call log_info,Packaged as: $(ZIP_PATH))
	@$(SMOKE_TEST) --check-bundle

# Install and enable extension
install: zip
	@command -v $(GNOME_EXTENSIONS) >/dev/null 2>&1 || { $(call log_error,$(GNOME_EXTENSIONS) is required for installation.); exit 1; }
	@$(call log_info,Installing GNOME extension...)
	$(GNOME_EXTENSIONS) install "$(ZIP_PATH)" --force
	@$(call log_info,Enabling GNOME extension...)
	$(GNOME_EXTENSIONS) enable "$(UUID)"
	@$(call log_info,Build and install complete. Please restart GNOME Shell (Alt+F2, r) or log out/in.)
