use std::fs;
use std::path::PathBuf;

fn exe_dir() -> Option<PathBuf> {
    std::env::current_exe().ok()?.parent().map(|p| p.to_path_buf())
}

/// Strictly whitelisted read of optional sidecar JSON configs located in `<exe_dir>/config/`.
/// Allows Deanship staff to update rules/faculties/texts without recompiling the executable.
#[tauri::command]
fn read_external_config(file_name: String) -> Option<String> {
    match file_name.as_str() {
        "rules.json" | "faculties.json" | "texts.json" | "update-source.json" => {
            let path = exe_dir()?.join("config").join(&file_name);
            fs::read_to_string(path).ok()
        }
        _ => None,
    }
}

/// Strictly whitelisted read of optional sidecar .docx templates located in `<exe_dir>/templates/`.
#[tauri::command]
fn read_external_template(file_name: String) -> Option<Vec<u8>> {
    match file_name.as_str() {
        "AQU_Arabic_Merged.docx" | "aqu_masters_en.docx" => {
            let path = exe_dir()?.join("templates").join(&file_name);
            fs::read(path).ok()
        }
        _ => None,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            read_external_config,
            read_external_template
        ])
        .run(tauri::generate_context!())
        .expect("error while running Al-Quds University Thesis Formatting Toolkit");
}
