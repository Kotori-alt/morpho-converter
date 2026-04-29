// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
use serde::Deserialize;
use std::path::Path;
use std::process::Command;

#[derive(Deserialize)]
struct ConvertOptions {
    format: String,
    resolution: Option<String>,
    video_bitrate: Option<String>,
    audio_bitrate: Option<String>,
    fps: Option<String>,
    sample_rate: Option<String>,
    channels: Option<String>,
    quality: Option<u8>,
    width: Option<u32>,
    height: Option<u32>,
    keep_aspect: Option<bool>,
}

#[tauri::command]
fn convert_ffmpeg(
    kind: String,
    input_path: String,
    output_name: String,
    options: ConvertOptions,
) -> Result<String, String> {
    let input = Path::new(&input_path);
    if !input.exists() {
        return Err("Input file not found".into());
    }
    let output_file = sanitize_file_name(&output_name);
    let mut output_dir = std::env::temp_dir();
    output_dir.push("morpho");
    std::fs::create_dir_all(&output_dir)
        .map_err(|e| format!("Failed to create temp directory: {}", e))?;
    let output_path = output_dir.join(output_file);
    if output_path.exists() {
        std::fs::remove_file(&output_path).ok();
    }

    let mut cmd = Command::new("ffmpeg");
    cmd.arg("-y").arg("-i").arg(&input_path);

    match kind.as_str() {
        "video" => {
            if let Some(res) = options.resolution {
                if !res.is_empty() {
                    cmd.arg("-vf").arg(res);
                }
            }
            if let Some(vbr) = options.video_bitrate {
                if !vbr.is_empty() {
                    cmd.arg("-b:v").arg(vbr);
                }
            }
            if let Some(abr) = options.audio_bitrate {
                if !abr.is_empty() {
                    cmd.arg("-b:a").arg(abr);
                }
            }
            if let Some(fps) = options.fps {
                if !fps.is_empty() {
                    cmd.arg("-r").arg(fps);
                }
            }
        }
        "audio" => {
            if let Some(abr) = options.audio_bitrate {
                if !abr.is_empty() {
                    cmd.arg("-b:a").arg(abr);
                }
            }
            if let Some(sr) = options.sample_rate {
                if !sr.is_empty() {
                    cmd.arg("-ar").arg(sr);
                }
            }
            if let Some(ch) = options.channels {
                if !ch.is_empty() {
                    cmd.arg("-ac").arg(ch);
                }
            }
        }
        "image" => {
            let mut resize = None;
            if let Some(width) = options.width {
                if width > 0 {
                    let height = options.height.unwrap_or(0);
                    let keep_aspect = options.keep_aspect.unwrap_or(true);
                    resize = Some(if keep_aspect {
                        if height > 0 {
                            format!("scale='min({},iw)':'min({},ih)'", width, height)
                        } else {
                            format!("scale='min({},iw)':-2", width)
                        }
                    } else {
                        if height > 0 {
                            format!("scale={}:{}", width, height)
                        } else {
                            format!("scale={}:trunc(ow/a/2)*2", width)
                        }
                    });
                }
            } else if let Some(height) = options.height {
                if height > 0 {
                    let keep_aspect = options.keep_aspect.unwrap_or(true);
                    resize = Some(if keep_aspect {
                        format!("scale=-2:'min({},ih)'", height)
                    } else {
                        format!("scale=trunc(oh*a/2)*2:{}", height)
                    });
                }
            }
            if let Some(filter) = resize {
                cmd.arg("-vf").arg(filter);
            }
            if let Some(quality) = options.quality {
                if options.format != "png" && options.format != "bmp" {
                    let q = quality.saturating_sub(1);
                    let qscale = 31 - ((q as u32 * 29) / 99);
                    cmd.arg("-q:v").arg(qscale.to_string());
                }
            }
        }
        "subtitle" => {
            if options.format == "txt" {
                std::fs::copy(&input_path, &output_path)
                    .map_err(|e| format!("Failed to copy subtitle: {}", e))?;
                return Ok(output_path.to_string_lossy().to_string());
            }
        }
        _ => {}
    }

    cmd.arg(output_path.as_os_str());
    let output = cmd.output().map_err(|e| format!("Failed to launch ffmpeg: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("ffmpeg failed: {}", stderr.trim()));
    }

    Ok(output_path.to_string_lossy().to_string())
}

fn sanitize_file_name(name: &str) -> String {
    Path::new(name)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "output.bin".into())
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_path::init())
        .invoke_handler(tauri::generate_handler![greet, convert_ffmpeg])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
