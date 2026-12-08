#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    fn config() -> Value {
        serde_json::from_str(include_str!("../tauri.conf.json"))
            .expect("tauri.conf.json is valid JSON")
    }

    #[test]
    fn app_identity() {
        let config = config();
        assert_eq!(config["productName"], "Comet");
        assert_eq!(config["identifier"], "app.kugie.comet");
        assert_eq!(config["app"]["windows"][0]["title"], "Comet");
    }
}
