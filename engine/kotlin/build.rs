use std::{env, fs, path::PathBuf};
fn main() {
    let root = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let core = root
        .ancestors()
        .map(|a| a.join("engine/core/src"))
        .find(|a| a.join("codec.rs").exists())
        .expect("project codec");
    let mut code = String::new();
    for name in ["source", "diagnostic", "budget", "codec"] {
        let path = core.join(format!("{name}.rs"));
        println!("cargo:rerun-if-changed={}", path.display());
        code += &format!("#[allow(dead_code)] #[path={path:?}] mod {name};\n");
    }
    fs::write(
        PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("common.rs"),
        code,
    )
    .unwrap();
}
