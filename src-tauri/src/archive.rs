use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use zip::write::FileOptions;
use zip::ZipWriter;

pub const MAX_PGN_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ArchiveError {
    BadName,
    Empty,
    NotUtf8,
    Io,
}

pub fn pgn_file_name(name: &str) -> Result<String, ArchiveError> {
    let trimmed = name.trim();
    let stem = trimmed
        .strip_suffix(".pgn")
        .or_else(|| trimmed.strip_suffix(".PGN"))
        .unwrap_or(trimmed);
    if stem.is_empty()
        || stem == "."
        || stem == ".."
        || stem.len() > 80
        || stem.chars().any(|ch| ch.is_control() || ch == '/' || ch == '\\')
    {
        return Err(ArchiveError::BadName);
    }
    Ok(format!("{stem}.pgn"))
}

pub fn read_text(path: &Path) -> Result<String, ArchiveError> {
    let bytes = fs::read(path).map_err(|_| ArchiveError::Io)?;
    if bytes.len() > MAX_PGN_BYTES {
        return Err(ArchiveError::Io);
    }
    String::from_utf8(bytes).map_err(|_| ArchiveError::NotUtf8)
}

pub fn write_text(path: &Path, text: &str) -> Result<(), ArchiveError> {
    if text.trim().is_empty() {
        return Err(ArchiveError::Empty);
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|_| ArchiveError::Io)?;
    }
    fs::write(path, text.as_bytes()).map_err(|_| ArchiveError::Io)
}

pub fn copy_into_archive(archive_dir: &Path, name: &str, text: &str) -> Result<PathBuf, ArchiveError> {
    let file_name = pgn_file_name(name)?;
    fs::create_dir_all(archive_dir).map_err(|_| ArchiveError::Io)?;
    let path = archive_dir.join(&file_name);
    write_text(&path, text)?;
    Ok(path)
}

pub fn zip_pgn_dir(archive_dir: &Path, dest: &Path) -> Result<u64, ArchiveError> {
    let mut names = Vec::new();
    let entries = fs::read_dir(archive_dir).map_err(|_| ArchiveError::Io)?;
    for entry in entries {
        let entry = entry.map_err(|_| ArchiveError::Io)?;
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("pgn") {
            continue;
        }
        if let Some(name) = path.file_name().and_then(|name| name.to_str()) {
            names.push((name.to_string(), path));
        }
    }
    names.sort_by(|left, right| left.0.cmp(&right.0));
    if names.is_empty() {
        return Err(ArchiveError::Empty);
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|_| ArchiveError::Io)?;
    }
    let file = fs::File::create(dest).map_err(|_| ArchiveError::Io)?;
    let mut zip = ZipWriter::new(file);
    let options = FileOptions::default();
    for (name, path) in &names {
        let bytes = fs::read(path).map_err(|_| ArchiveError::Io)?;
        zip.start_file(name, options).map_err(|_| ArchiveError::Io)?;
        zip.write_all(&bytes).map_err(|_| ArchiveError::Io)?;
    }
    zip.finish().map_err(|_| ArchiveError::Io)?;
    let len = fs::metadata(dest).map_err(|_| ArchiveError::Io)?.len();
    Ok(len)
}

#[cfg(test)]
fn read_zip_entries(path: &Path) -> Result<Vec<(String, Vec<u8>)>, ArchiveError> {
    let file = fs::File::open(path).map_err(|_| ArchiveError::Io)?;
    let mut archive = zip::ZipArchive::new(file).map_err(|_| ArchiveError::Io)?;
    let mut entries = Vec::new();
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(|_| ArchiveError::Io)?;
        let name = entry.name().to_string();
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).map_err(|_| ArchiveError::Io)?;
        entries.push((name, bytes));
    }
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir() -> PathBuf {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        let path = std::env::temp_dir().join(format!("chess-pgn-{nanos}"));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn rejects_names_that_leave_the_archive_directory() {
        assert_eq!(pgn_file_name("../game"), Err(ArchiveError::BadName));
        assert_eq!(pgn_file_name("a/b.pgn"), Err(ArchiveError::BadName));
        assert_eq!(pgn_file_name(".."), Err(ArchiveError::BadName));
        assert_eq!(pgn_file_name("game.pgn").unwrap(), "game.pgn");
    }

    #[test]
    fn writes_the_exact_bytes_and_zips_them() {
        let dir = temp_dir();
        let text = "[Event \"Demo Chess Board\"]\n\n1. e4 *\n";
        write_text(&dir.join("outside.pgn"), text).unwrap();
        assert_eq!(fs::read_to_string(dir.join("outside.pgn")).unwrap(), text);
        assert_eq!(read_text(&dir.join("missing.pgn")), Err(ArchiveError::Io));
        assert_eq!(read_text(&dir.join("outside.pgn")).unwrap(), text);

        copy_into_archive(&dir.join("games"), "Game", text).unwrap();
        copy_into_archive(&dir.join("games"), "other.pgn", "1. d4 *\n").unwrap();
        let dest = dir.join("archive.zip");
        let bytes = zip_pgn_dir(&dir.join("games"), &dest).unwrap();
        assert!(bytes > 0);
        let entries = read_zip_entries(&dest).unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].0, "Game.pgn");
        assert_eq!(entries[0].1, text.as_bytes());
        assert_eq!(entries[1].0, "other.pgn");
        assert_eq!(zip_pgn_dir(&dir.join("empty"), &dir.join("none.zip")), Err(ArchiveError::Io));
        fs::create_dir_all(dir.join("empty")).unwrap();
        assert_eq!(zip_pgn_dir(&dir.join("empty"), &dir.join("none.zip")), Err(ArchiveError::Empty));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn rejects_blank_text_and_invalid_utf8() {
        let dir = temp_dir();
        assert_eq!(write_text(&dir.join("blank.pgn"), "  \n"), Err(ArchiveError::Empty));
        fs::write(dir.join("bad.pgn"), [0xff, 0xfe]).unwrap();
        assert_eq!(read_text(&dir.join("bad.pgn")), Err(ArchiveError::NotUtf8));
        let _ = fs::remove_dir_all(dir);
    }
}
