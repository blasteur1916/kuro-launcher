mod bench;
mod capture;
mod an_anime;
mod cartridges;
mod catalog;
mod commands;
mod diagnostics;
mod discord_rpc;
mod dlss;
mod downloads;
mod epic_local;
mod extra_launchers;
mod focus_log;
mod game_scan;
mod fortnite;
mod gamepad;
#[macro_use]
mod i18n;
#[cfg(target_os = "linux")]
mod heroic_local;
mod launchers_local;
mod minecraft;
mod models;
mod ocr;
mod optimizer;
mod overlay;
mod platform;
mod plugins;
mod proc_scan;
mod steam_api;
mod steam_local;
mod steam_stats;
mod roblox_games;
mod screen_probe;
mod steam_accounts;
mod protect;
mod storage;
mod thumbs;
mod tray;
mod updates;
mod user_plugins;
mod native_plugins;
mod wine_runners;
mod valorant;
mod vdf;
mod voice;
mod watcher;
mod webview_mem;

use commands::{
    add_custom_game, add_timeline_bookmark, apply_boost_preset, apply_windows_gaming_baseline,
    capture_clip_frame, check_for_update, clean_shader_and_temp_cache, compress_for_discord,
    copy_capture_to_clipboard, delete_capture, download_and_install_update, open_release_page, get_boost_status, get_clip_waveform,
    get_discord_rpc_status, get_epic_path, get_launcher_diagnostics, export_launcher_diagnostics, get_game_achievements, get_game_details, get_games,
    get_hd_backdrop, get_latest_overlay_toast, get_playtime_analytics, get_replay_status,
    debug_log, get_debug_log_path, get_platform_info, install_ffmpeg, repair_capture, update_dev_theme, get_gamepad_status, get_plugins, get_running_games, get_settings, get_steam_path, get_steam_social, get_uninstalled_steam_games, install_cs2_gsi,
    install_dota2_gsi, install_steam_game, launch_game, list_audio_devices, list_captures, open_app_data_folder,
    open_captures_folder, open_game_folder, remove_custom_game, rename_capture,
    reset_custom_heroes, restore_boost, run_manual_boost, save_replay_clip, save_settings,
    send_capture_to_discord_webhook, set_custom_hero, set_plugin_enabled, update_gamepad_settings, set_game_boost_config, share_clip_link,
    start_replay_buffer, stop_game, stop_replay_buffer, take_screenshot,
    test_overlay_notification, toggle_favorite, toggle_pin_capture, trim_clip, uninstall_app,
    update_boost_settings, update_capture_settings, update_discord_settings, update_preferences,
    update_profile_customization,
};
use tauri_plugin_global_shortcut::ShortcutState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // One Kuro at a time: two would record into the same replay buffer
        // (mixed-up clips, auto-clips counted twice, twice the FPS cost).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| tray::show_main(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        capture::handle_global_shortcut(app, shortcut);
                    }
                })
                .build(),
        )
        .setup(|app| {
            let handle = app.handle().clone();
            let settings = storage::load_settings(&handle);
            i18n::set_language(&settings.language);
            let _ = capture::sync_global_shortcuts(&handle, &settings.capture);
            gamepad::apply_settings(settings.gamepad_enabled, settings.gamepad_home_shortcut);
            gamepad::start_gamepad_thread(handle.clone());
            focus_log::start();
            if let Err(e) = tray::init(&handle) {
                eprintln!("tray icon unavailable: {e}");
            }
            // Replay stays on while clipping is enabled: clips must never miss a moment.
            if settings.capture.clips_enabled {
                let bg = handle.clone();
                std::thread::spawn(move || {
                    let _ = capture::start_replay_buffer(&bg);
                });
            }
            std::thread::spawn(|| {
                discord_rpc::sync_discord_presence(true, discord_rpc::DEFAULT_DISCORD_CLIENT_ID, None);
            });
            std::thread::spawn(optimizer::repair_gpu_preferences_once);
            tauri::async_runtime::spawn(commands::backfill_custom_game_metadata(handle.clone()));
            {
                let h = handle.clone();
                tauri::async_runtime::spawn(async move {
                    if launchers_local::prefetch_hoyo_art().await {
                        let _ = tauri::Emitter::emit(&h, "library-changed", ());
                    }
                });
            }
            {
                // Games outside the launchers, found in the background after startup.
                let h = handle.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(8));
                    platform::lower_current_thread_priority();
                    let found = commands::scan_pc_games_now(&h);
                    let _ = tauri::Emitter::emit(&h, "pc-games-found", found.len());
                });
            }
            let rt_app = handle.clone();
            optimizer::start_realtime_boost_daemon(rt_app);
            watcher::start_background_watcher(handle.clone());
            voice::apply(&handle, settings.capture.voice_commands);
            {
                let h = handle.clone();
                std::thread::spawn(move || watcher::ensure_cs2_gsi(&h));
            }
            Ok(())
        })
        .manage(updates::PendingUpdate::default())
        .on_window_event(|window, event| {
            use tauri::Manager;
            // Closing the window hides it: Kuro keeps running in the tray.
            // Back in front: the web view gets its full memory back.
            if let tauri::WindowEvent::Focused(true) = event {
                if window.label() == "main" {
                    webview_mem::set_low_memory(window.app_handle(), false);
                }
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" && storage::load_settings(window.app_handle()).close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            updates::check_update,
            updates::install_update,
            thumbs::clip_thumbnail,
            get_steam_path,
            get_epic_path,
            get_launcher_diagnostics,
            export_launcher_diagnostics,
            get_games,
            get_playtime_analytics,
            launch_game,
            get_running_games,
            stop_game,
            get_settings,
            save_settings,
            get_plugins,
            set_plugin_enabled,
            user_plugins::list_user_plugins,
            user_plugins::set_user_plugin_enabled,
            user_plugins::read_user_plugin,
            user_plugins::open_user_plugins_folder,
            native_plugins::native_plugin_call,
            native_plugins::native_plugin_stop,
            native_plugins::build_native_plugin,
            commands::list_wine_runners,
            commands::set_wine_runner,
            get_gamepad_status,
            update_gamepad_settings,
            update_preferences,
            update_profile_customization,
            update_discord_settings,
            get_discord_rpc_status,
            send_capture_to_discord_webhook,
            get_boost_status,
            update_boost_settings,
            apply_boost_preset,
            set_game_boost_config,
            apply_windows_gaming_baseline,
            run_manual_boost,
            restore_boost,
            clean_shader_and_temp_cache,
            get_game_achievements,
            update_capture_settings,
            toggle_favorite,
            add_custom_game,
            remove_custom_game,
            get_steam_social,
            get_hd_backdrop,
            get_game_details,
            set_custom_hero,
            open_game_folder,
            open_app_data_folder,
            uninstall_app,
            reset_custom_heroes,
            install_cs2_gsi,
            install_dota2_gsi,
            list_audio_devices,
            get_platform_info,
            install_ffmpeg,
            repair_capture,
            update_dev_theme,
            debug_log,
            get_debug_log_path,
            get_replay_status,
            start_replay_buffer,
            stop_replay_buffer,
            save_replay_clip,
            trim_clip,
            compress_for_discord,
            share_clip_link,
            get_clip_waveform,
            capture_clip_frame,
            rename_capture,
            add_timeline_bookmark,
            get_latest_overlay_toast,
            test_overlay_notification,
            copy_capture_to_clipboard,
            toggle_pin_capture,
            take_screenshot,
            list_captures,
            delete_capture,
            open_captures_folder,
            check_for_update,
            download_and_install_update,
            open_release_page,
            i18n::set_ui_language,
            commands::get_achievement_overview,
            commands::save_collections,
            commands::set_streamable_account,
            commands::get_pc_games,
            commands::set_custom_cover,
            commands::set_custom_logo,
            commands::search_roblox_experiences,
            commands::add_roblox_experience,
            commands::remove_roblox_experience,
            commands::steamgriddb_get,
            tray::set_tray_recent,
            commands::set_home_visibility,
            commands::get_gpu_dlss_status,
            commands::get_downloads,
            commands::get_catalog_home,
            commands::browse_catalog,
            commands::search_catalog,
            commands::open_store_uri,
            commands::get_steam_libraries,
            commands::start_steam_download,
            commands::resume_steam_download,
            commands::open_store_downloads,
            commands::get_game_dlss_info,
            commands::install_dlss5,
            commands::uninstall_dlss5,
            commands::get_game_install_info,
            commands::get_protondb_summary,
            commands::open_link,
            commands::get_steam_accounts,
            commands::run_fps_benchmark,
            commands::switch_steam_account,
            get_uninstalled_steam_games,
            install_steam_game,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|_app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            capture::stop_replay_buffer_process();
            discord_rpc::disconnect_discord_rpc();
            native_plugins::kill_all();
            let _ = optimizer::restore_after_game();
        }
    });
}
