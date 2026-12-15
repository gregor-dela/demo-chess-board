use std::path::PathBuf;

use tauri::Manager;
use tauri_plugin_dialog::DialogExt;

use crate::archive::{self, ArchiveError};

#[derive(serde::Serialize)]
pub struct CommandError {
    pub code: &'static str,
}

fn code(error: ArchiveError) -> CommandError {
    CommandError {
        code: match error {
            ArchiveError::BadName => "bad_name",
            ArchiveError::Empty => "empty",
            ArchiveError::NotUtf8 => "not_utf8",
            ArchiveError::Io => "io",
        },
    }
}

fn games_dir(app: &tauri::AppHandle) -> Result<PathBuf, CommandError> {
    let base = app.path().app_data_dir().map_err(|_| CommandError { code: "io" })?;
    Ok(base.join("games"))
}

fn path_from_dialog(file: tauri_plugin_dialog::FilePath) -> Result<PathBuf, CommandError> {
    file.into_path().map_err(|_| CommandError { code: "io" })
}

#[tauri::command]
pub fn open_pgn(app: tauri::AppHandle) -> Result<Option<String>, CommandError> {
    let picked = app.dialog().file().add_filter("PGN", &["pgn"]).blocking_pick_file();
    let Some(file) = picked else {
        return Ok(None);
    };
    let path = path_from_dialog(file)?;
    archive::read_text(&path).map(Some).map_err(code)
}

#[tauri::command]
pub fn save_pgn(app: tauri::AppHandle, text: String, suggested_name: String) -> Result<Option<String>, CommandError> {
    let file_name = archive::pgn_file_name(&suggested_name).map_err(code)?;
    let picked = app
        .dialog()
        .file()
        .set_file_name(&file_name)
        .add_filter("PGN", &["pgn"])
        .blocking_save_file();
    let Some(file) = picked else {
        return Ok(None);
    };
    let path = path_from_dialog(file)?;
    archive::write_text(&path, &text).map_err(code)?;
    archive::copy_into_archive(&games_dir(&app)?, &file_name, &text).map_err(code)?;
    Ok(Some(path.display().to_string()))
}

#[tauri::command]
pub fn export_archive(app: tauri::AppHandle) -> Result<Option<String>, CommandError> {
    let picked = app
        .dialog()
        .file()
        .set_file_name("games.zip")
        .add_filter("Zip", &["zip"])
        .blocking_save_file();
    let Some(file) = picked else {
        return Ok(None);
    };
    let dest = path_from_dialog(file)?;
    archive::zip_pgn_dir(&games_dir(&app)?, &dest).map_err(code)?;
    Ok(Some(dest.display().to_string()))
}
