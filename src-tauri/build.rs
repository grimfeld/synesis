fn main() {
    // Android 15+ devices may use 16 KB memory pages, and Google Play refuses
    // a 64-bit library laid out for 4 KB ones
    // (https://developer.android.com/guide/practices/page-sizes). NDK r28
    // links for 16 KB by itself; these are the flags that page gives for
    // r27 and older, harmless on a newer one. Set here rather than in
    // RUSTFLAGS, which `tauri android build` replaces with its own.
    // scripts/check-page-size.mjs checks the result in the release workflow.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
        println!("cargo:rustc-link-arg-cdylib=-Wl,-z,max-page-size=16384");
        println!("cargo:rustc-link-arg-cdylib=-Wl,-z,common-page-size=16384");
    }
    tauri_build::build()
}
