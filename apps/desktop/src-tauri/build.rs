fn main() {
    // Release builds bake in the crash-report DSN (`crash.rs`); rebuild when it changes.
    println!("cargo:rerun-if-env-changed=SENTRY_DSN");
    tauri_build::build()
}
