#include <node_api.h>
#include <dlfcn.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef void (*event_cb_t)(const char *json, void *ctx);
typedef void (*frame_cb_t)(const char *id, void *io_surface, uint32_t width, uint32_t height, void *ctx);

typedef void (*fn_set_event_callback)(event_cb_t, void *);
typedef void (*fn_set_frame_callback)(frame_cb_t, void *);
typedef void (*fn_release_iosurface)(void *);
typedef bool (*fn_create)(const char *, double, double, double, bool, const char *, const char *, const char *, double, int32_t, const char *);
typedef void (*fn_resize)(const char *, double, double, double);
typedef void (*fn_set_appearance)(const char *, bool, const char *, const char *, const char *, double, int32_t, const char *);
typedef void (*fn_set_focus)(const char *, bool);
typedef void (*fn_set_visible)(const char *, bool);
typedef void (*fn_feed)(const char *, const uint8_t *, int32_t, bool);
typedef bool (*fn_send_key)(const char *, int32_t, uint32_t, uint32_t, uint32_t, const char *, uint32_t, bool);
typedef void (*fn_send_text)(const char *, const char *);
typedef void (*fn_send_preedit)(const char *, const char *);
typedef void (*fn_send_paste)(const char *, const char *);
typedef void (*fn_mouse_pos)(const char *, double, double, uint32_t);
typedef bool (*fn_mouse_button)(const char *, bool, int32_t, uint32_t);
typedef void (*fn_mouse_scroll)(const char *, double, double, bool, int32_t);
typedef bool (*fn_action)(const char *, const char *);
typedef bool (*fn_has_selection)(const char *);
typedef char *(*fn_get_selection)(const char *);
typedef char *(*fn_get_ime_point)(const char *);
typedef char *(*fn_read_viewport)(const char *);
typedef void (*fn_free_string)(char *);
typedef void (*fn_destroy)(const char *);

static void *g_lib = NULL;
static fn_set_event_callback sym_set_event_callback = NULL;
static fn_set_frame_callback sym_set_frame_callback = NULL;
static fn_release_iosurface sym_release_iosurface = NULL;
static fn_create sym_create = NULL;
static fn_resize sym_resize = NULL;
static fn_set_appearance sym_set_appearance = NULL;
static fn_set_focus sym_set_focus = NULL;
static fn_set_visible sym_set_visible = NULL;
static fn_feed sym_feed = NULL;
static fn_send_key sym_send_key = NULL;
static fn_send_text sym_send_text = NULL;
static fn_send_preedit sym_send_preedit = NULL;
static fn_send_paste sym_send_paste = NULL;
static fn_mouse_pos sym_mouse_pos = NULL;
static fn_mouse_button sym_mouse_button = NULL;
static fn_mouse_scroll sym_mouse_scroll = NULL;
static fn_action sym_action = NULL;
static fn_has_selection sym_has_selection = NULL;
static fn_get_selection sym_get_selection = NULL;
static fn_get_ime_point sym_get_ime_point = NULL;
static fn_read_viewport sym_read_viewport = NULL;
static fn_free_string sym_free_string = NULL;
static fn_destroy sym_destroy = NULL;

static napi_threadsafe_function g_event_tsfn = NULL;
static napi_threadsafe_function g_frame_tsfn = NULL;

typedef struct {
    char *id;
    void *io_surface;
    uint32_t width;
    uint32_t height;
} frame_msg_t;

static void call_js_event(napi_env env, napi_value js_cb, void *context, void *data) {
    (void)context;
    char *json = (char *)data;
    if (env != NULL && js_cb != NULL && json != NULL) {
        napi_value undefined, arg;
        napi_get_undefined(env, &undefined);
        napi_create_string_utf8(env, json, NAPI_AUTO_LENGTH, &arg);
        napi_call_function(env, undefined, js_cb, 1, &arg, NULL);
    }
    free(json);
}

static void on_swift_event(const char *json, void *ctx) {
    (void)ctx;
    if (!g_event_tsfn || !json) return;
    char *copy = strdup(json);
    if (!copy) return;
    if (napi_call_threadsafe_function(g_event_tsfn, copy, napi_tsfn_nonblocking) != napi_ok) {
        free(copy);
    }
}

static void call_js_frame(napi_env env, napi_value js_cb, void *context, void *data) {
    (void)context;
    frame_msg_t *msg = (frame_msg_t *)data;
    if (!msg) return;
    if (env != NULL && js_cb != NULL) {
        napi_value undefined, argv[4];
        napi_get_undefined(env, &undefined);
        napi_create_string_utf8(env, msg->id, NAPI_AUTO_LENGTH, &argv[0]);
        void *buf_data = NULL;
        napi_create_buffer_copy(env, sizeof(void *), &msg->io_surface, &buf_data, &argv[1]);
        napi_create_uint32(env, msg->width, &argv[2]);
        napi_create_uint32(env, msg->height, &argv[3]);
        napi_call_function(env, undefined, js_cb, 4, argv, NULL);
    } else if (sym_release_iosurface && msg->io_surface) {
        sym_release_iosurface(msg->io_surface);
    }
    free(msg->id);
    free(msg);
}

static void on_swift_frame(const char *id, void *io_surface, uint32_t width, uint32_t height, void *ctx) {
    (void)ctx;
    if (!g_frame_tsfn || !id || !io_surface) {
        if (sym_release_iosurface && io_surface) sym_release_iosurface(io_surface);
        return;
    }
    frame_msg_t *msg = (frame_msg_t *)malloc(sizeof(frame_msg_t));
    if (!msg) {
        if (sym_release_iosurface) sym_release_iosurface(io_surface);
        return;
    }
    msg->id = strdup(id);
    msg->io_surface = io_surface;
    msg->width = width;
    msg->height = height;
    if (!msg->id || napi_call_threadsafe_function(g_frame_tsfn, msg, napi_tsfn_nonblocking) != napi_ok) {
        if (sym_release_iosurface) sym_release_iosurface(io_surface);
        free(msg->id);
        free(msg);
    }
}

static char *get_utf8_optional(napi_env env, napi_value val) {
    napi_valuetype t;
    if (napi_typeof(env, val, &t) != napi_ok || t != napi_string) return NULL;
    size_t len = 0;
    if (napi_get_value_string_utf8(env, val, NULL, 0, &len) != napi_ok) return NULL;
    char *buf = (char *)malloc(len + 1);
    if (!buf) return NULL;
    napi_get_value_string_utf8(env, val, buf, len + 1, &len);
    return buf;
}

static napi_value js_load(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value argv[1];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (argc < 1) {
        napi_throw_type_error(env, NULL, "dylibPath required");
        return NULL;
    }
    char *path = get_utf8_optional(env, argv[0]);
    if (!path) {
        napi_throw_type_error(env, NULL, "invalid dylibPath");
        return NULL;
    }
    if (g_lib == NULL) {
        g_lib = dlopen(path, RTLD_NOW | RTLD_LOCAL);
        if (!g_lib) {
            const char *err = dlerror();
            free(path);
            napi_throw_error(env, NULL, err ? err : "dlopen failed");
            return NULL;
        }
#define LOAD_SYM(field, name)                                     \
    field = (typeof(field))dlsym(g_lib, name);                    \
    if (!field) {                                                 \
        free(path);                                               \
        napi_throw_error(env, NULL, "missing symbol: " name);     \
        return NULL;                                              \
    }
        LOAD_SYM(sym_set_event_callback, "rove_ghostty_set_event_callback");
        LOAD_SYM(sym_set_frame_callback, "rove_ghostty_set_frame_callback");
        LOAD_SYM(sym_release_iosurface, "rove_ghostty_release_iosurface");
        LOAD_SYM(sym_create, "rove_ghostty_create");
        LOAD_SYM(sym_resize, "rove_ghostty_resize");
        LOAD_SYM(sym_set_appearance, "rove_ghostty_set_appearance");
        LOAD_SYM(sym_set_focus, "rove_ghostty_set_focus");
        LOAD_SYM(sym_set_visible, "rove_ghostty_set_visible");
        LOAD_SYM(sym_feed, "rove_ghostty_feed");
        LOAD_SYM(sym_send_key, "rove_ghostty_send_key");
        LOAD_SYM(sym_send_text, "rove_ghostty_send_text");
        LOAD_SYM(sym_send_preedit, "rove_ghostty_send_preedit");
        LOAD_SYM(sym_send_paste, "rove_ghostty_send_paste");
        LOAD_SYM(sym_mouse_pos, "rove_ghostty_mouse_pos");
        LOAD_SYM(sym_mouse_button, "rove_ghostty_mouse_button");
        LOAD_SYM(sym_mouse_scroll, "rove_ghostty_mouse_scroll");
        LOAD_SYM(sym_action, "rove_ghostty_action");
        LOAD_SYM(sym_has_selection, "rove_ghostty_has_selection");
        LOAD_SYM(sym_get_selection, "rove_ghostty_get_selection");
        LOAD_SYM(sym_get_ime_point, "rove_ghostty_get_ime_point");
        LOAD_SYM(sym_read_viewport, "rove_ghostty_read_viewport");
        LOAD_SYM(sym_free_string, "rove_ghostty_free_string");
        LOAD_SYM(sym_destroy, "rove_ghostty_destroy");
#undef LOAD_SYM
    }
    free(path);
    napi_value result;
    napi_get_boolean(env, true, &result);
    return result;
}

static napi_value js_set_event_callback(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value argv[1];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_set_event_callback) return NULL;
    if (g_event_tsfn) {
        sym_set_event_callback(NULL, NULL);
        napi_release_threadsafe_function(g_event_tsfn, napi_tsfn_abort);
        g_event_tsfn = NULL;
    }
    if (argc >= 1) {
        napi_valuetype t;
        napi_typeof(env, argv[0], &t);
        if (t == napi_function) {
            napi_value name;
            napi_create_string_utf8(env, "rove-ghostty-events", NAPI_AUTO_LENGTH, &name);
            napi_create_threadsafe_function(env, argv[0], NULL, name, 0, 1, NULL, NULL, NULL, call_js_event, &g_event_tsfn);
            napi_unref_threadsafe_function(env, g_event_tsfn);
            sym_set_event_callback(on_swift_event, NULL);
        }
    }
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value js_set_frame_callback(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value argv[1];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_set_frame_callback) return NULL;
    if (g_frame_tsfn) {
        sym_set_frame_callback(NULL, NULL);
        napi_release_threadsafe_function(g_frame_tsfn, napi_tsfn_abort);
        g_frame_tsfn = NULL;
    }
    if (argc >= 1) {
        napi_valuetype t;
        napi_typeof(env, argv[0], &t);
        if (t == napi_function) {
            napi_value name;
            napi_create_string_utf8(env, "rove-ghostty-frames", NAPI_AUTO_LENGTH, &name);
            napi_create_threadsafe_function(env, argv[0], NULL, name, 0, 1, NULL, NULL, NULL, call_js_frame, &g_frame_tsfn);
            napi_unref_threadsafe_function(env, g_frame_tsfn);
            sym_set_frame_callback(on_swift_frame, NULL);
        }
    }
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value js_release_iosurface(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value argv[1];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_release_iosurface || argc < 1) return NULL;
    void *buf_data = NULL;
    size_t buf_len = 0;
    if (napi_get_buffer_info(env, argv[0], &buf_data, &buf_len) == napi_ok && buf_data && buf_len >= sizeof(void *)) {
        void *ptr = *(void **)buf_data;
        if (ptr) sym_release_iosurface(ptr);
    }
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value js_create(napi_env env, napi_callback_info info) {
    size_t argc = 11;
    napi_value argv[11];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_create || argc < 11) {
        napi_throw_error(env, NULL, "create requires 11 arguments");
        return NULL;
    }
    char *id = get_utf8_optional(env, argv[0]);
    double w = 0, h = 0, scale = 2.0, fontSize = 15.0;
    bool dark = true;
    int32_t scrollback = 10000;
    napi_get_value_double(env, argv[1], &w);
    napi_get_value_double(env, argv[2], &h);
    napi_get_value_double(env, argv[3], &scale);
    napi_get_value_bool(env, argv[4], &dark);
    char *fg = get_utf8_optional(env, argv[5]);
    char *bg = get_utf8_optional(env, argv[6]);
    char *fontFamily = get_utf8_optional(env, argv[7]);
    napi_get_value_double(env, argv[8], &fontSize);
    napi_get_value_int32(env, argv[9], &scrollback);
    char *palette = get_utf8_optional(env, argv[10]);

    bool ok = id ? sym_create(id, w, h, scale, dark, fg, bg, fontFamily, fontSize, scrollback, palette) : false;
    free(id);
    free(fg);
    free(bg);
    free(fontFamily);
    free(palette);
    napi_value out;
    napi_get_boolean(env, ok, &out);
    return out;
}

static napi_value js_resize(napi_env env, napi_callback_info info) {
    size_t argc = 4;
    napi_value argv[4];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_resize || argc < 4) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    double w = 0, h = 0, scale = 2.0;
    napi_get_value_double(env, argv[1], &w);
    napi_get_value_double(env, argv[2], &h);
    napi_get_value_double(env, argv[3], &scale);
    if (id) sym_resize(id, w, h, scale);
    free(id);
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value js_set_appearance(napi_env env, napi_callback_info info) {
    size_t argc = 8;
    napi_value argv[8];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_set_appearance || argc < 8) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    bool dark = true;
    double fontSize = 15.0;
    int32_t scrollback = 10000;
    napi_get_value_bool(env, argv[1], &dark);
    char *fg = get_utf8_optional(env, argv[2]);
    char *bg = get_utf8_optional(env, argv[3]);
    char *fontFamily = get_utf8_optional(env, argv[4]);
    napi_get_value_double(env, argv[5], &fontSize);
    napi_get_value_int32(env, argv[6], &scrollback);
    char *palette = get_utf8_optional(env, argv[7]);
    if (id) sym_set_appearance(id, dark, fg, bg, fontFamily, fontSize, scrollback, palette);
    free(id);
    free(fg);
    free(bg);
    free(fontFamily);
    free(palette);
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value js_set_focus(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value argv[2];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_set_focus || argc < 2) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    bool focused = false;
    napi_get_value_bool(env, argv[1], &focused);
    if (id) sym_set_focus(id, focused);
    free(id);
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value js_set_visible(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value argv[2];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_set_visible || argc < 2) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    bool visible = true;
    napi_get_value_bool(env, argv[1], &visible);
    if (id) sym_set_visible(id, visible);
    free(id);
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value js_feed(napi_env env, napi_callback_info info) {
    size_t argc = 3;
    napi_value argv[3];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_feed || argc < 3) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    void *data = NULL;
    size_t len = 0;
    napi_get_buffer_info(env, argv[1], &data, &len);
    bool isReplay = false;
    napi_get_value_bool(env, argv[2], &isReplay);
    if (id) sym_feed(id, (const uint8_t *)data, (int32_t)len, isReplay);
    free(id);
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value js_send_key(napi_env env, napi_callback_info info) {
    size_t argc = 8;
    napi_value argv[8];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_send_key || argc < 8) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    int32_t action = 1;
    uint32_t keycode = 0, mods = 0, consumed = 0, unshifted = 0;
    bool composing = false;
    napi_get_value_int32(env, argv[1], &action);
    napi_get_value_uint32(env, argv[2], &keycode);
    napi_get_value_uint32(env, argv[3], &mods);
    napi_get_value_uint32(env, argv[4], &consumed);
    char *text = get_utf8_optional(env, argv[5]);
    napi_get_value_uint32(env, argv[6], &unshifted);
    napi_get_value_bool(env, argv[7], &composing);
    bool ok = id ? sym_send_key(id, action, keycode, mods, consumed, text, unshifted, composing) : false;
    free(id);
    free(text);
    napi_value out;
    napi_get_boolean(env, ok, &out);
    return out;
}

static napi_value js_send_text(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value argv[2];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_send_text || argc < 2) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    char *text = get_utf8_optional(env, argv[1]);
    if (id && text) sym_send_text(id, text);
    free(id);
    free(text);
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value js_send_preedit(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value argv[2];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_send_preedit || argc < 2) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    char *text = get_utf8_optional(env, argv[1]);
    if (id) sym_send_preedit(id, text);
    free(id);
    free(text);
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value js_send_paste(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value argv[2];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_send_paste || argc < 2) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    char *text = get_utf8_optional(env, argv[1]);
    if (id && text) sym_send_paste(id, text);
    free(id);
    free(text);
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value js_mouse_pos(napi_env env, napi_callback_info info) {
    size_t argc = 4;
    napi_value argv[4];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_mouse_pos || argc < 4) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    double x = 0, y = 0;
    uint32_t mods = 0;
    napi_get_value_double(env, argv[1], &x);
    napi_get_value_double(env, argv[2], &y);
    napi_get_value_uint32(env, argv[3], &mods);
    if (id) sym_mouse_pos(id, x, y, mods);
    free(id);
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value js_mouse_button(napi_env env, napi_callback_info info) {
    size_t argc = 4;
    napi_value argv[4];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_mouse_button || argc < 4) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    bool pressed = false;
    int32_t button = 0;
    uint32_t mods = 0;
    napi_get_value_bool(env, argv[1], &pressed);
    napi_get_value_int32(env, argv[2], &button);
    napi_get_value_uint32(env, argv[3], &mods);
    bool ok = id ? sym_mouse_button(id, pressed, button, mods) : false;
    free(id);
    napi_value out;
    napi_get_boolean(env, ok, &out);
    return out;
}

static napi_value js_mouse_scroll(napi_env env, napi_callback_info info) {
    size_t argc = 5;
    napi_value argv[5];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_mouse_scroll || argc < 5) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    double dx = 0, dy = 0;
    bool precision = true;
    int32_t momentum = 0;
    napi_get_value_double(env, argv[1], &dx);
    napi_get_value_double(env, argv[2], &dy);
    napi_get_value_bool(env, argv[3], &precision);
    napi_get_value_int32(env, argv[4], &momentum);
    if (id) sym_mouse_scroll(id, dx, dy, precision, momentum);
    free(id);
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value js_action(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value argv[2];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_action || argc < 2) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    char *act = get_utf8_optional(env, argv[1]);
    bool ok = (id && act) ? sym_action(id, act) : false;
    free(id);
    free(act);
    napi_value out;
    napi_get_boolean(env, ok, &out);
    return out;
}

static napi_value js_has_selection(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value argv[1];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_has_selection || argc < 1) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    bool ok = id ? sym_has_selection(id) : false;
    free(id);
    napi_value out;
    napi_get_boolean(env, ok, &out);
    return out;
}

static napi_value js_get_selection(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value argv[1];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_get_selection || argc < 1) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    char *text = id ? sym_get_selection(id) : NULL;
    free(id);
    napi_value out;
    napi_create_string_utf8(env, text ? text : "", NAPI_AUTO_LENGTH, &out);
    if (text && sym_free_string) sym_free_string(text);
    return out;
}

static napi_value js_get_ime_point(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value argv[1];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_get_ime_point || argc < 1) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    char *json = id ? sym_get_ime_point(id) : NULL;
    free(id);
    napi_value out;
    napi_create_string_utf8(env, json ? json : "{}", NAPI_AUTO_LENGTH, &out);
    if (json && sym_free_string) sym_free_string(json);
    return out;
}

static napi_value js_read_viewport(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value argv[1];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_read_viewport || argc < 1) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    char *text = id ? sym_read_viewport(id) : NULL;
    free(id);
    napi_value out;
    napi_create_string_utf8(env, text ? text : "", NAPI_AUTO_LENGTH, &out);
    if (text && sym_free_string) sym_free_string(text);
    return out;
}

static napi_value js_destroy(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value argv[1];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (!sym_destroy || argc < 1) return NULL;
    char *id = get_utf8_optional(env, argv[0]);
    if (id) sym_destroy(id);
    free(id);
    napi_value undef;
    napi_get_undefined(env, &undef);
    return undef;
}

static napi_value init(napi_env env, napi_value exports) {
    napi_property_descriptor props[] = {
        {"load", NULL, js_load, NULL, NULL, NULL, napi_default, NULL},
        {"setEventCallback", NULL, js_set_event_callback, NULL, NULL, NULL, napi_default, NULL},
        {"setFrameCallback", NULL, js_set_frame_callback, NULL, NULL, NULL, napi_default, NULL},
        {"releaseIOSurface", NULL, js_release_iosurface, NULL, NULL, NULL, napi_default, NULL},
        {"create", NULL, js_create, NULL, NULL, NULL, napi_default, NULL},
        {"resize", NULL, js_resize, NULL, NULL, NULL, napi_default, NULL},
        {"setAppearance", NULL, js_set_appearance, NULL, NULL, NULL, napi_default, NULL},
        {"setFocus", NULL, js_set_focus, NULL, NULL, NULL, napi_default, NULL},
        {"setVisible", NULL, js_set_visible, NULL, NULL, NULL, napi_default, NULL},
        {"feed", NULL, js_feed, NULL, NULL, NULL, napi_default, NULL},
        {"sendKey", NULL, js_send_key, NULL, NULL, NULL, napi_default, NULL},
        {"sendText", NULL, js_send_text, NULL, NULL, NULL, napi_default, NULL},
        {"sendPreedit", NULL, js_send_preedit, NULL, NULL, NULL, napi_default, NULL},
        {"sendPaste", NULL, js_send_paste, NULL, NULL, NULL, napi_default, NULL},
        {"mousePos", NULL, js_mouse_pos, NULL, NULL, NULL, napi_default, NULL},
        {"mouseButton", NULL, js_mouse_button, NULL, NULL, NULL, napi_default, NULL},
        {"mouseScroll", NULL, js_mouse_scroll, NULL, NULL, NULL, napi_default, NULL},
        {"action", NULL, js_action, NULL, NULL, NULL, napi_default, NULL},
        {"hasSelection", NULL, js_has_selection, NULL, NULL, NULL, napi_default, NULL},
        {"getSelection", NULL, js_get_selection, NULL, NULL, NULL, napi_default, NULL},
        {"getImePoint", NULL, js_get_ime_point, NULL, NULL, NULL, napi_default, NULL},
        {"readViewport", NULL, js_read_viewport, NULL, NULL, NULL, napi_default, NULL},
        {"destroy", NULL, js_destroy, NULL, NULL, NULL, napi_default, NULL},
    };
    napi_define_properties(env, exports, sizeof(props) / sizeof(props[0]), props);
    return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, init)
