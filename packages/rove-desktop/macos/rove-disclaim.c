#include <dlfcn.h>
#include <errno.h>
#include <spawn.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

extern char **environ;

typedef int (*setdisclaim_fn)(posix_spawnattr_t *, int);

static int exit_code_for_errno(int err) {
    return err == ENOENT ? 127 : 126;
}

static void exec_fallback(char *const argv[]) {
    execvp(argv[0], argv);
    int err = errno;
    fprintf(stderr, "rove-disclaim: exec %s: %s\n", argv[0], strerror(err));
    _exit(exit_code_for_errno(err));
}

int main(int argc, char *argv[]) {
    if (argc < 2 || argv[1][0] == '\0') {
        fprintf(stderr, "usage: rove-disclaim <command> [args...]\n");
        return 2;
    }

    char *const *child_argv = &argv[1];
    void *sym = dlsym(RTLD_DEFAULT, "responsibility_spawnattrs_setdisclaim");
    if (sym == NULL) {
        exec_fallback(child_argv);
    }

    setdisclaim_fn setdisclaim = NULL;
    memcpy(&setdisclaim, &sym, sizeof(setdisclaim));

    posix_spawnattr_t attrs;
    if (posix_spawnattr_init(&attrs) != 0) {
        exec_fallback(child_argv);
    }

    if (posix_spawnattr_setflags(&attrs, POSIX_SPAWN_SETEXEC) != 0 || setdisclaim(&attrs, 1) != 0) {
        posix_spawnattr_destroy(&attrs);
        exec_fallback(child_argv);
    }

    int rc = posix_spawnp(NULL, child_argv[0], NULL, &attrs, child_argv, environ);
    posix_spawnattr_destroy(&attrs);

    if (rc == ENOTSUP || rc == EINVAL) {
        exec_fallback(child_argv);
    }

    fprintf(stderr, "rove-disclaim: spawn %s: %s\n", child_argv[0], strerror(rc));
    return exit_code_for_errno(rc);
}
