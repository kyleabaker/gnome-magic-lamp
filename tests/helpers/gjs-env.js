/*
 * GNOME Magic Lamp for GNOME Shell
 *
 * Copyright (C) 2025
 *     Kyle Baker <https://github.com/kyleabaker/gnome-magic-lamp>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */
import { registerHooks } from 'node:module';

export const mockState = {
  monitors: [{ x: 0, y: 0, width: 1920, height: 1080 }],
  primaryMonitor: { x: 0, y: 0, width: 1920, height: 1080 },
  overviewVisible: false,
  _modalCount: 0,
  get modalCount() {
    return this._modalCount;
  },
  set modalCount(val) {
    this._modalCount = val;
    globalThis.__GJS_MOCKS__?._setModalCount?.(val);
  },
  _actionMode: 1, // Shell.ActionMode.NORMAL
  get actionMode() {
    return this._actionMode;
  },
  set actionMode(val) {
    this._actionMode = val;
    globalThis.__GJS_MOCKS__?._setActionMode?.(val);
  },
  modalActorFocusStack: [],
  animationsEnabled: true,
  reducedMotion: 0, // St.ReducedMotion.NO_PREFERENCE
  activeWorkspace: null,
  dashBox: null,
  dashRedisplay: null,
  windowTrackerApp: null,
  windowActors: [],
  layoutDirection: 1, // LTR
  monitorScale: 1,
  reset() {
    this.monitors = [{ x: 0, y: 0, width: 1920, height: 1080 }];
    this.primaryMonitor = this.monitors[0];
    this.overviewVisible = false;
    this.modalCount = 0;
    this.actionMode = 1; // Shell.ActionMode.NORMAL
    this.modalActorFocusStack.length = 0;
    this.animationsEnabled = true;
    this.reducedMotion = 0;
    this.activeWorkspace = null;
    this.dashBox = null;
    this.dashRedisplay = null;
    this.windowTrackerApp = null;
    this.windowActors = [];
    this.layoutDirection = 1;
    this.monitorScale = 1;
    MainMock.uiGroup.children = [];
    MainMock.uiGroup.add_child(MainMock.layoutManager.modalDialogGroup);
    globalThis.global.window_group.children = [];
  },
};

class SignalEmitter {
  constructor() {
    this._signals = new Map();
    this._nextSignalId = 1;
  }

  connect(name, callback) {
    const id = this._nextSignalId++;
    this._signals.set(id, { name, callback });
    return id;
  }

  disconnect(id) {
    this._signals.delete(id);
  }

  emit(name, ...args) {
    for (const { name: sigName, callback } of this._signals.values()) {
      if (sigName === name) {
        callback(this, ...args);
      }
    }
  }
}

export class MockTimeline extends SignalEmitter {
  constructor({ actor, duration } = {}) {
    super();
    this.actor = actor;
    this.duration = duration;
    this.started = false;
    this.stopped = false;
    this._progress = 0;
  }

  start() {
    this.started = true;
  }

  stop() {
    this.stopped = true;
  }

  get_progress() {
    return this._progress;
  }

  setProgress(p) {
    this._progress = p;
  }
}

export class MockDeformEffect {
  _actor = null;
  _tiles = [1, 1];
  invalidated = 0;

  constructor(...args) {
    if (typeof this._init === 'function') {
      this._init(...args);
    }
  }

  _init() {
    // Intentional no-op base hook for GObject subclass super._init() calls.
  }

  vfunc_set_actor(actor) {
    this._actor = actor;
  }

  get_actor() {
    return this._actor;
  }

  get actor() {
    return this._actor;
  }

  set_n_tiles(x, y) {
    this._tiles = [x, y];
  }

  invalidate() {
    this.invalidated++;
  }
}

export class MockActor extends SignalEmitter {
  constructor({
    x = 100,
    y = 100,
    width = 800,
    height = 600,
    parent = null,
    metaWindow = null,
  } = {}) {
    super();
    this._x = x;
    this._y = y;
    this._width = width;
    this._height = height;
    this._parent = parent;
    this.meta_window = metaWindow;
    this.visible = true;
    this._effects = new Map();
  }

  get_x() {
    return this._x;
  }

  get_y() {
    return this._y;
  }

  get_size() {
    return [this._width, this._height];
  }

  get_parent() {
    return this._parent;
  }

  show() {
    this.visible = true;
  }

  hide() {
    this.visible = false;
  }

  add_effect_with_name(name, effect) {
    this._effects.set(name, effect);
    effect.vfunc_set_actor(this);
  }

  get_effect(name) {
    return this._effects.get(name) || null;
  }

  remove_effect(effect) {
    for (const [name, eff] of this._effects.entries()) {
      if (eff === effect) {
        this._effects.delete(name);
        effect.vfunc_set_actor(null);
        break;
      }
    }
  }
}

export class MockContainer extends SignalEmitter {
  constructor(name = 'container') {
    super();
    this.name = name;
    this.children = [];
    this.redrawCount = 0;
    this._parent = null;
    this.destroyed = false;
  }

  get_parent() {
    return this._parent;
  }

  get_children() {
    return this.children;
  }

  add_child(actor) {
    if (!this.children.includes(actor)) {
      this.children.push(actor);
    }
    actor._parent = this;
  }

  insert_child_below(actor, sibling) {
    const existingIdx = this.children.indexOf(actor);
    if (existingIdx >= 0) {
      this.children.splice(existingIdx, 1);
    }
    const siblingIdx = this.children.indexOf(sibling);
    if (siblingIdx >= 0) {
      this.children.splice(siblingIdx, 0, actor);
    } else {
      this.children.push(actor);
    }
    actor._parent = this;
  }

  set_child_below_sibling(actor, sibling) {
    const existingIdx = this.children.indexOf(actor);
    if (existingIdx < 0) return;
    this.children.splice(existingIdx, 1);
    if (sibling === null || sibling === undefined) {
      this.children.unshift(actor);
      return;
    }
    const siblingIdx = this.children.indexOf(sibling);
    if (siblingIdx >= 0) {
      this.children.splice(siblingIdx, 0, actor);
    } else {
      this.children.unshift(actor);
    }
  }

  remove_child(actor) {
    const idx = this.children.indexOf(actor);
    if (idx >= 0) {
      this.children.splice(idx, 1);
    }
    if (actor._parent === this) {
      actor._parent = null;
    }
  }

  queue_redraw() {
    this.redrawCount++;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.emit('destroy');
    for (const child of [...this.children]) {
      this.remove_child(child);
    }
  }
}

export class MockClutterActor extends MockContainer {
  constructor({
    name = 'actor',
    reactive = false,
    clip_to_allocation = false,
    x = 0,
    y = 0,
  } = {}) {
    super(name);
    this.reactive = reactive;
    this.clip_to_allocation = clip_to_allocation;
    this.x = x;
    this.y = y;
  }
}

const uiGroup = new MockContainer('uiGroup');
const modalDialogGroup = new MockContainer('modalDialogGroup');
uiGroup.add_child(modalDialogGroup);

export const MainMock = {
  uiGroup,
  get modalCount() {
    return mockState.modalCount;
  },
  get actionMode() {
    return mockState.actionMode;
  },
  modalActorFocusStack: mockState.modalActorFocusStack,
  layoutManager: new (class extends SignalEmitter {
    get modalDialogGroup() {
      return modalDialogGroup;
    }

    get monitors() {
      return mockState.monitors;
    }

    get primaryMonitor() {
      return mockState.primaryMonitor;
    }
  })(),
  overview: {
    get visible() {
      return mockState.overviewVisible;
    },
    get dash() {
      if (!mockState.dashBox) return null;
      return {
        _box: mockState.dashBox,
        _redisplay: () => mockState.dashRedisplay?.(),
      };
    },
  },
  wm: {
    _shouldAnimateActor: () => true,
    _shellwm: {
      completed_minimize: () => {},
      completed_unminimize: () => {},
    },
  },
};

globalThis.global = {
  window_manager: new SignalEmitter(),
  window_group: new MockContainer('window_group'),
  workspace_manager: {
    get_active_workspace: () => mockState.activeWorkspace,
  },
  get_window_actors: () => mockState.windowActors,
  display: {
    get_monitor_scale: () => mockState.monitorScale,
    get_current_layout_direction: () => mockState.layoutDirection,
  },
};

globalThis.__GJS_MOCKS__ = {
  GObject: {
    registerClass: (metaOrCls, maybeCls) => {
      if (maybeCls) {
        maybeCls.$gtypeName = metaOrCls?.GTypeName ?? null;
        return maybeCls;
      }
      return metaOrCls;
    },
  },
  Gio: {
    SettingsBindFlags: {
      DEFAULT: 0,
      GET: 1,
      SET: 2,
      NO_SENSITIVITY: 4,
      GET_NO_CHANGES: 8,
      INVERT_BOOLEAN: 16,
    },
  },
  Clutter: {
    Actor: MockClutterActor,
    DeformEffect: MockDeformEffect,
    Timeline: MockTimeline,
    TextDirection: {
      NONE: 0,
      LTR: 1,
      RTL: 2,
    },
  },
  St: {
    Side: {
      TOP: 0,
      RIGHT: 1,
      BOTTOM: 2,
      LEFT: 3,
    },
    ReducedMotion: {
      NO_PREFERENCE: 0,
      REDUCE: 1,
    },
    Settings: {
      get: () => ({
        get enable_animations() {
          return mockState.animationsEnabled;
        },
        get reduced_motion() {
          return mockState.reducedMotion;
        },
        get reducedMotion() {
          return mockState.reducedMotion;
        },
      }),
    },
  },
  Shell: {
    ActionMode: {
      NONE: 0,
      NORMAL: 1,
      OVERVIEW: 1 << 1,
      LOCK_SCREEN: 1 << 2,
      UNLOCK_SCREEN: 1 << 3,
      LOGIN_SCREEN: 1 << 4,
      SYSTEM_MODAL: 1 << 5,
      LOOKING_GLASS: 1 << 6,
      POPUP: 1 << 7,
    },
    WindowTracker: {
      get_default: () => ({
        get_window_app: (metaWin) =>
          typeof mockState.windowTrackerApp === 'function'
            ? mockState.windowTrackerApp(metaWin)
            : mockState.windowTrackerApp,
      }),
    },
  },
  Main: MainMock,
  Extension: class Extension {
    constructor(settings = null) {
      this._settings = settings;
    }

    getSettings() {
      return this._settings;
    }
  },
  ExtensionPreferences: class ExtensionPreferences {
    constructor(settings = null) {
      this._settings = settings;
    }

    getSettings() {
      return this._settings;
    }
  },
  Adw: {
    HeaderBar: class HeaderBar {
      constructor() {
        this.packedStart = [];
      }

      pack_start(widget) {
        this.packedStart.push(widget);
      }

      *[Symbol.iterator]() {
        // Empty mock container yields no child widgets.
      }
    },
    PreferencesPage: class PreferencesPage {
      static new() {
        return new PreferencesPage();
      }

      title = '';
      groups = [];

      set_title(title) {
        this.title = title;
      }

      add(group) {
        this.groups.push(group);
      }
    },
    PreferencesGroup: class PreferencesGroup {
      static new() {
        return new PreferencesGroup();
      }

      constructor(props = {}) {
        this.title = props.title ?? '';
        this.rows = [];
      }

      set_title(title) {
        this.title = title;
      }

      add(row) {
        this.rows.push(row);
      }
    },
    ActionRow: class ActionRow {
      static new() {
        return new ActionRow();
      }

      constructor(props = {}) {
        this.title = props.title ?? '';
        this.subtitle = props.subtitle ?? '';
        this.suffixes = [];
        this.activatableWidget = null;
      }

      set_title(title) {
        this.title = title;
      }

      set_subtitle(subtitle) {
        this.subtitle = subtitle;
      }

      add_suffix(widget) {
        this.suffixes.push(widget);
      }

      set_activatable_widget(widget) {
        this.activatableWidget = widget;
      }
    },
    ComboRow: class ComboRow extends SignalEmitter {
      constructor(props = {}) {
        super();
        this.title = props.title ?? '';
        this.model = props.model ?? null;
        this._selected = 0;
      }

      set_selected(index) {
        if (typeof index !== 'number' || !Number.isInteger(index)) {
          throw new TypeError(
            `Adw.ComboRow.set_selected expected integer index, got ${typeof index}`
          );
        }
        this._selected = index;
      }

      get_selected() {
        return this._selected;
      }

      get selected() {
        return this._selected;
      }
    },
    SwitchRow: class SwitchRow extends SignalEmitter {
      constructor(props = {}) {
        super();
        this.title = props.title ?? '';
        this.subtitle = props.subtitle ?? '';
        this._active = Boolean(props.active ?? false);
      }

      set_active(val) {
        const next = Boolean(val);
        if (this._active !== next) {
          this._active = next;
          this.emit('notify::active');
        }
      }

      get_active() {
        return this._active;
      }

      get active() {
        return this._active;
      }

      set active(val) {
        this.set_active(val);
      }
    },
  },
  Gtk: {
    Align: { END: 2, CENTER: 3 },
    PositionType: { RIGHT: 1 },
    StringList: class StringList {
      static new(items = []) {
        return new StringList(items);
      }

      constructor(items = []) {
        this.items = [...items];
      }

      get_string(index) {
        return this.items[index] ?? null;
      }
    },
    Adjustment: class Adjustment extends SignalEmitter {
      constructor(props = {}) {
        super();
        this.lower = props.lower ?? 0;
        this.upper = props.upper ?? 100;
        this.step_increment = props.step_increment ?? 1;
        this.page_increment = props.page_increment ?? 10;
        this._value = Number(props.value ?? this.lower);
      }

      set_value(val) {
        const next = Number(val);
        if (this._value !== next) {
          this._value = next;
          this.emit('notify::value');
        }
      }

      get_value() {
        return this._value;
      }

      get value() {
        return this._value;
      }

      set value(val) {
        this.set_value(val);
      }
    },
    Button: class Button extends SignalEmitter {
      constructor(props = {}) {
        super();
        Object.assign(this, props);
        this.iconName = '';
        this.cssClasses = [];
      }

      set_icon_name(name) {
        this.iconName = name;
      }

      add_css_class(name) {
        if (!this.cssClasses.includes(name)) {
          this.cssClasses.push(name);
        }
      }
    },
    Scale: class Scale extends SignalEmitter {
      constructor(props = {}) {
        super();
        Object.assign(this, props);
        this._value = 0;
        this.drawValue = false;
        this.sizeRequest = [0, 0];
      }

      set_draw_value(val) {
        this.drawValue = Boolean(val);
      }

      set_value(val) {
        if (this.adjustment) {
          this.adjustment.set_value(val);
        } else {
          this._value = Number(val);
        }
      }

      get_value() {
        return this.adjustment ? this.adjustment.get_value() : this._value;
      }

      set_size_request(w, h) {
        this.sizeRequest = [w, h];
      }
    },
    ComboBoxText: class ComboBoxText extends SignalEmitter {
      constructor(props = {}) {
        super();
        Object.assign(this, props);
        this.items = [];
        this.activeIndex = -1;
      }

      append_text(text) {
        this.items.push(String(text));
      }

      set_active(index) {
        if (typeof index !== 'number' || !Number.isInteger(index)) {
          throw new TypeError(
            `Gtk.ComboBoxText.set_active expected integer index, got ${typeof index}`
          );
        }
        this.activeIndex = index;
      }

      get_active_text() {
        return this.items[this.activeIndex] ?? null;
      }
    },
    Switch: class Switch extends SignalEmitter {
      constructor(props = {}) {
        super();
        Object.assign(this, props);
        this.active = false;
      }

      set_active(val) {
        this.active = Boolean(val);
      }

      get_active() {
        return this.active;
      }

      set_valign(align) {
        this.valign = align;
      }
    },
  },
};

const MODULE_MAP = {
  'gi://GObject': 'export default globalThis.__GJS_MOCKS__.GObject;',
  'gi://Gio': 'export default globalThis.__GJS_MOCKS__.Gio;',
  'gi://Clutter': 'export default globalThis.__GJS_MOCKS__.Clutter;',
  'gi://St': 'export default globalThis.__GJS_MOCKS__.St;',
  'gi://Shell': 'export default globalThis.__GJS_MOCKS__.Shell;',
  'gi://Adw': 'export default globalThis.__GJS_MOCKS__.Adw;',
  'gi://Gtk': 'export default globalThis.__GJS_MOCKS__.Gtk;',
  'resource:///org/gnome/shell/ui/main.js':
    'export const uiGroup = globalThis.__GJS_MOCKS__.Main.uiGroup; export const layoutManager = globalThis.__GJS_MOCKS__.Main.layoutManager; export const overview = globalThis.__GJS_MOCKS__.Main.overview; export const wm = globalThis.__GJS_MOCKS__.Main.wm; export const modalActorFocusStack = globalThis.__GJS_MOCKS__.Main.modalActorFocusStack; export let modalCount = 0; export let actionMode = 1; globalThis.__GJS_MOCKS__._setModalCount = (v) => { modalCount = v; }; globalThis.__GJS_MOCKS__._setActionMode = (v) => { actionMode = v; };',
  'resource:///org/gnome/shell/extensions/extension.js':
    'export const Extension = globalThis.__GJS_MOCKS__.Extension;',
  'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js':
    'export const ExtensionPreferences = globalThis.__GJS_MOCKS__.ExtensionPreferences;',
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(MODULE_MAP, specifier)) {
      return {
        url: `data:text/javascript,${encodeURIComponent(MODULE_MAP[specifier])}`,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});

export function createMockGioSettings(initial = {}) {
  const emitter = new SignalEmitter();
  const defaults = {
    effect: 'default',
    duration: 400,
    'ease-out': false,
    'x-tiles': 20,
    'y-tiles': 20,
    'enable-logging': false,
  };
  const store = {
    ...defaults,
    ...initial,
  };
  const bindings = [];

  const syncBindingsForKey = (key) => {
    for (const binding of bindings) {
      if (
        binding.key === key &&
        binding.target[binding.property] !== store[key]
      ) {
        binding.target[binding.property] = store[key];
      }
    }
  };

  const notifyChanged = (key) => {
    syncBindingsForKey(key);
    emitter.emit(`changed::${key}`, key);
    emitter.emit('changed', key);
  };

  return {
    store,
    settings_schema: {
      list_keys: () => Object.keys(defaults),
    },
    connect: (name, cb) => emitter.connect(name, cb),
    disconnect: (id) => emitter.disconnect(id),
    emit: (name, ...args) => emitter.emit(name, ...args),
    get signalCount() {
      return emitter._signals.size;
    },
    bind: (key, target, property) => {
      bindings.push({ key, target, property });
      target[property] = store[key];
      target.connect?.(`notify::${property}`, () => {
        const next = target[property];
        if (store[key] !== next) {
          store[key] = next;
          notifyChanged(key);
        }
      });
    },
    reset: (key) => {
      if (Object.hasOwn(defaults, key)) {
        store[key] = defaults[key];
        notifyChanged(key);
      }
    },
    get_string: (k) => store[k],
    set_string: (k, v) => {
      store[k] = v;
      notifyChanged(k);
    },
    get_double: (k) => store[k],
    set_double: (k, v) => {
      store[k] = v;
      notifyChanged(k);
    },
    get_boolean: (k) => store[k],
    set_boolean: (k, v) => {
      store[k] = v;
      notifyChanged(k);
    },
  };
}
