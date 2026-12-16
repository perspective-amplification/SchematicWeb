# ngspice 47 WebAssembly

The checked-in runtime comes from [Chris Collins's published build](https://geekychris.github.io/tools/spice/). The single-threaded engine is based on the official ngspice 47 release, built using Emscripten 6.0.12. The build omits XSPICE, OSDI and KLU. See [the licence notices](LICENSE.txt) for component terms.

The [build script](build-source/build.sh), [BSD-3-Clause wrapper](build-source/ngwrap.c) and [exact upstream archive](build-source/ngspice-47.tar.gz) are included for rebuilding or relinking. Run the following with Emscripten 6.0.12 active on a Unix-like system.

```sh
cd vendor/ngspice/build-source
WORK="$PWD" bash build.sh
```

Use a separate working directory if you want to keep the extracted source outside the checkout. The archive SHA-256 is `894e649651f1838a14095e5a5439e7d3aa63e87ede14d283173fda4fcdef675f`.
