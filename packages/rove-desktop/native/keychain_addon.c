#include <CoreFoundation/CoreFoundation.h>
#include <Security/Security.h>
#include <node_api.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    napi_async_work work;
    napi_deferred deferred;
    char *service;
    char *account;
    OSStatus status;
    char *secret;
    size_t secret_len;
} keychain_req_t;

static void free_req(keychain_req_t *req) {
    if (!req) return;
    if (req->secret) {
        memset(req->secret, 0, req->secret_len);
        free(req->secret);
    }
    free(req->service);
    free(req->account);
    free(req);
}

static char *read_utf8_arg(napi_env env, napi_value val) {
    size_t len = 0;
    if (napi_get_value_string_utf8(env, val, NULL, 0, &len) != napi_ok) return NULL;
    char *buf = (char *)malloc(len + 1);
    if (!buf) return NULL;
    size_t copied = 0;
    if (napi_get_value_string_utf8(env, val, buf, len + 1, &copied) != napi_ok) {
        free(buf);
        return NULL;
    }
    buf[copied] = '\0';
    return buf;
}

static void execute_lookup(napi_env env, void *data) {
    (void)env;
    keychain_req_t *req = (keychain_req_t *)data;
    CFStringRef service = CFStringCreateWithCString(NULL, req->service, kCFStringEncodingUTF8);
    CFStringRef account = CFStringCreateWithCString(NULL, req->account, kCFStringEncodingUTF8);
    if (!service || !account) {
        if (service) CFRelease(service);
        if (account) CFRelease(account);
        req->status = errSecParam;
        return;
    }

    const void *keys[] = {
        kSecClass,
        kSecAttrService,
        kSecAttrAccount,
        kSecReturnData,
        kSecMatchLimit,
    };
    const void *vals[] = {
        kSecClassGenericPassword,
        service,
        account,
        kCFBooleanTrue,
        kSecMatchLimitOne,
    };
    CFDictionaryRef query = CFDictionaryCreate(
        NULL, keys, vals, 5, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
    CFRelease(service);
    CFRelease(account);
    if (!query) {
        req->status = errSecAllocate;
        return;
    }

    CFTypeRef result = NULL;
    OSStatus status = SecItemCopyMatching(query, &result);
    CFRelease(query);
    req->status = status;

    if (status == errSecSuccess && result && CFGetTypeID(result) == CFDataGetTypeID()) {
        CFDataRef cf_data = (CFDataRef)result;
        CFIndex len = CFDataGetLength(cf_data);
        if (len >= 0) {
            req->secret = (char *)malloc((size_t)len + 1);
            if (req->secret) {
                if (len > 0) {
                    CFDataGetBytes(cf_data, CFRangeMake(0, len), (UInt8 *)req->secret);
                }
                req->secret[len] = '\0';
                req->secret_len = (size_t)len;
            } else {
                req->status = errSecAllocate;
            }
        }
    }
    if (result) CFRelease(result);
}

static const char *status_code(OSStatus status) {
    if (status == errSecItemNotFound) return "NOT_FOUND";
    if (status == errSecUserCanceled || status == errSecAuthFailed || status == errSecInteractionNotAllowed) {
        return "DENIED";
    }
    return "ERROR";
}

static void complete_lookup(napi_env env, napi_status status, void *data) {
    keychain_req_t *req = (keychain_req_t *)data;
    napi_value out;
    napi_create_object(env, &out);

    if (status == napi_ok && req->status == errSecSuccess && req->secret != NULL) {
        napi_value v_ok, v_val;
        napi_get_boolean(env, true, &v_ok);
        napi_create_string_utf8(env, req->secret, req->secret_len, &v_val);
        napi_set_named_property(env, out, "ok", v_ok);
        napi_set_named_property(env, out, "value", v_val);
    } else {
        napi_value v_ok, v_code, v_status;
        napi_get_boolean(env, false, &v_ok);
        napi_create_string_utf8(env, status_code(req->status), NAPI_AUTO_LENGTH, &v_code);
        napi_create_int32(env, (int32_t)req->status, &v_status);
        napi_set_named_property(env, out, "ok", v_ok);
        napi_set_named_property(env, out, "code", v_code);
        napi_set_named_property(env, out, "status", v_status);
    }

    napi_resolve_deferred(env, req->deferred, out);
    napi_delete_async_work(env, req->work);
    free_req(req);
}

static napi_value js_get_generic_password(napi_env env, napi_callback_info info) {
    size_t argc = 2;
    napi_value argv[2];
    napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
    if (argc < 2) {
        napi_throw_type_error(env, NULL, "getGenericPassword(service, account) requires two strings");
        return NULL;
    }

    char *service = read_utf8_arg(env, argv[0]);
    char *account = read_utf8_arg(env, argv[1]);
    if (!service || !account) {
        free(service);
        free(account);
        napi_throw_type_error(env, NULL, "service and account must be strings");
        return NULL;
    }

    keychain_req_t *req = (keychain_req_t *)calloc(1, sizeof(keychain_req_t));
    if (!req) {
        free(service);
        free(account);
        napi_throw_error(env, NULL, "out of memory");
        return NULL;
    }
    req->service = service;
    req->account = account;

    napi_value promise;
    if (napi_create_promise(env, &req->deferred, &promise) != napi_ok) {
        free_req(req);
        return NULL;
    }

    napi_value resource_name;
    napi_create_string_utf8(env, "rove-keychain:lookup", NAPI_AUTO_LENGTH, &resource_name);
    if (napi_create_async_work(
            env, NULL, resource_name, execute_lookup, complete_lookup, req, &req->work) != napi_ok ||
        napi_queue_async_work(env, req->work) != napi_ok) {
        if (req->work) napi_delete_async_work(env, req->work);
        free_req(req);
        napi_throw_error(env, NULL, "failed to queue keychain lookup");
        return NULL;
    }
    return promise;
}

static napi_value init(napi_env env, napi_value exports) {
    napi_value fn;
    napi_create_function(env, "getGenericPassword", NAPI_AUTO_LENGTH, js_get_generic_password, NULL, &fn);
    napi_set_named_property(env, exports, "getGenericPassword", fn);
    return exports;
}

NAPI_MODULE(NODE_GYP_MODULE_NAME, init)
