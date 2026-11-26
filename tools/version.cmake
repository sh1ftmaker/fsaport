# cmake -DSRC=<repo> -DOUT=<header> -P tools/version.cmake
# Writes the port's version (git commit, branch, whether the tree had changes,
# and the commit's date) as a C header for SETTINGS > ABOUT (platform/settings.cpp).
# Rewritten only when it changes, so an unchanged tree rebuilds nothing.
execute_process(COMMAND git -C ${SRC} rev-parse --short=10 HEAD OUTPUT_VARIABLE C OUTPUT_STRIP_TRAILING_WHITESPACE ERROR_QUIET)
execute_process(COMMAND git -C ${SRC} rev-parse --abbrev-ref HEAD OUTPUT_VARIABLE B OUTPUT_STRIP_TRAILING_WHITESPACE ERROR_QUIET)
execute_process(COMMAND git -C ${SRC} log -1 --format=%cs OUTPUT_VARIABLE D OUTPUT_STRIP_TRAILING_WHITESPACE ERROR_QUIET)
execute_process(COMMAND git -C ${SRC} status --porcelain --untracked-files=no OUTPUT_VARIABLE S OUTPUT_STRIP_TRAILING_WHITESPACE ERROR_QUIET)
if(NOT C)
  set(C "unknown")
endif()
if(S)
  set(C "${C}+changes")
endif()
set(TEXT "#define FSA_VERSION_COMMIT \"${C}\"\n#define FSA_VERSION_BRANCH \"${B}\"\n#define FSA_VERSION_DATE \"${D}\"\n")
if(EXISTS ${OUT})
  file(READ ${OUT} OLD)
endif()
if(NOT "${OLD}" STREQUAL "${TEXT}")
  file(WRITE ${OUT} "${TEXT}")
endif()
