mod archive;
mod commands;

use tauri::menu::{Menu, MenuItem, Submenu};
use tauri::tray::TrayIconBuilder;
use tauri::{Emitter, Manager};

fn show_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let open = MenuItem::with_id(app, "open-pgn", "Open PGN", true, Some("CmdOrCtrl+O"))?;
    let save = MenuItem::with_id(app, "save-pgn", "Save PGN", true, Some("CmdOrCtrl+S"))?;
    let export = MenuItem::with_id(app, "export-archive", "Export archive", true, Some("CmdOrCtrl+E"))?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, Some("CmdOrCtrl+Q"))?;
    let file = Submenu::with_items(app, "File", true, &[&open, &save, &export, &quit])?;
    let menu = Menu::with_items(app, &[&file])?;
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        if event.id().0 == "quit" {
            app.exit(0);
            return;
        }
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.emit("menu", event.id().0.clone());
        }
    });

    let show = MenuItem::with_id(app, "show-window", "Show", true, None::<&str>)?;
    let tray_quit = MenuItem::with_id(app, "tray-quit", "Quit", true, None::<&str>)?;
    let tray_menu = Menu::with_items(app, &[&show, &tray_quit])?;
    let mut tray = TrayIconBuilder::new()
        .menu(&tray_menu)
        .on_menu_event(|app, event| {
            if event.id().0 == "show-window" {
                show_main(app);
            }
            if event.id().0 == "tray-quit" {
                app.exit(0);
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| setup(app))
        .invoke_handler(tauri::generate_handler![
            commands::open_pgn,
            commands::save_pgn,
            commands::export_archive
        ])
        .run(tauri::generate_context!())
        .expect("error while running Demo Chess Board");
}
