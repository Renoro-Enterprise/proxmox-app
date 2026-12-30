mod address;
mod console;
mod pve;
mod settings;
mod trust;
mod update;

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    #[cfg(windows)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::new().build());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_opener::init());

    builder
        .invoke_handler(tauri::generate_handler![
            pve::probe, pve::login, pve::saved, pve::logout, pve::overview, pve::power, pve::api, console::console_open, console::console_send, console::console_close, update::check_update, update::install_update
        ])
        .setup(|app| {
            let settings = settings::Settings::new(app.path().app_config_dir()?);
            app.manage(pve::Session::restore(&settings));
            app.manage(settings);
            app.manage(console::Console::default());
            // Das Fenster zeigt nur die eingebaute Oberfläche, nie fremde Seiten.
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .on_navigation(|url| url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost") || (cfg!(debug_assertions) && url.host_str() == Some("localhost")));
            #[cfg(desktop)]
            let window = window.title("Proxmox App").inner_size(960.0, 720.0).min_inner_size(360.0, 480.0).center();
            window.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Die App konnte nicht starten");
}
