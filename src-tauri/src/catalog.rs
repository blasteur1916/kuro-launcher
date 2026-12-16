//! Store catalog: browse and search games from every store, owned or not,
//! with or without their launcher installed. No account or API key:
//! - Steam's public store endpoints (featured, paged search, search);
//! - CheapShark (prices and deals across Steam, Epic, GOG, Ubisoft, GMG,
//!   Fanatical…, including the free giveaways).

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize, Default)]
pub struct CatalogOffer {
    pub store: String,
    /// Current price; 0 = free.
    pub price: f64,
    pub regular: f64,
    pub discount: u32,
    pub currency: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct CatalogItem {
    pub id: String,
    pub title: String,
    pub steam_appid: Option<String>,
    /// Fallback image when there is no Steam cover.
    pub image: String,
    pub offers: Vec<CatalogOffer>,
    /// "riot", "battlenet", "hoyo", "recomp"; empty for the PC stores.
    pub source: String,
    /// Original game of a recomp or port.
    pub subtitle: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct CatalogHome {
    pub free: Vec<CatalogItem>,
    pub deals: Vec<CatalogItem>,
    pub top_sellers: Vec<CatalogItem>,
    pub new_releases: Vec<CatalogItem>,
    pub specials: Vec<CatalogItem>,
    /// Riot, Battle.net and HoYoverse games.
    pub launchers: Vec<CatalogItem>,
}

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("Kuro/", env!("CARGO_PKG_VERSION"), " (+https://github.com/blasteur1916/kuro-launcher)"))
        .timeout(Duration::from_secs(15))
        .build()
        .unwrap_or_default()
}

async fn get_json(url: impl AsRef<str>) -> Option<Value> {
    client().get(url.as_ref()).send().await.ok()?.error_for_status().ok()?.json().await.ok()
}

fn store_name(id: &str) -> &'static str {
    match id {
        "1" => "Steam",
        "2" => "GamersGate",
        "3" => "Green Man Gaming",
        "7" => "GOG",
        "11" => "Humble",
        "13" => "Ubisoft",
        "15" => "Fanatical",
        "21" => "WinGameStore",
        "23" => "GameBillet",
        "25" => "Epic Games",
        "27" => "Gamesplanet",
        "30" => "IndieGala",
        "32" => "AllYouPlay",
        "35" => "DreamGame",
        _ => "Store",
    }
}

fn steam_url(appid: &str) -> String {
    format!("https://store.steampowered.com/app/{appid}")
}

/// The app id inside a Steam asset URL (`…/apps/<id>/…`).
pub fn appid_from_asset_url(url: &str) -> Option<String> {
    let rest = url.split("/apps/").nth(1)?;
    let id: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    (!id.is_empty()).then_some(id)
}

fn num(v: &Value) -> f64 {
    match v {
        Value::Number(n) => n.as_f64().unwrap_or(0.0),
        Value::String(s) => s.trim().parse().unwrap_or(0.0),
        _ => 0.0,
    }
}

fn str_of(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or_default().to_string()
}

/// Items of one Steam `featuredcategories` list.
pub fn parse_steam_featured(list: &Value) -> Vec<CatalogItem> {
    let Some(items) = list.get("items").and_then(|i| i.as_array()) else { return Vec::new() };
    let mut seen = std::collections::HashSet::new();
    items
        .iter()
        .filter_map(|it| {
            let id = it.get("id").map(num)? as u64;
            if id == 0 || !seen.insert(id) {
                return None;
            }
            let appid = id.to_string();
            let final_price = num(it.get("final_price")?) / 100.0;
            let original = it.get("original_price").map(num).unwrap_or(0.0) / 100.0;
            Some(CatalogItem {
                id: format!("steam_{appid}"),
                title: str_of(it, "name"),
                image: str_of(it, "large_capsule_image"),
                offers: vec![CatalogOffer {
                    store: "Steam".into(),
                    price: final_price,
                    regular: original.max(final_price),
                    discount: it.get("discount_percent").map(num).unwrap_or(0.0) as u32,
                    currency: str_of(it, "currency"),
                    url: steam_url(&appid),
                }],
                steam_appid: Some(appid),
                ..Default::default()
            })
        })
        .collect()
}

/// CheapShark deals, grouped by game (one item, several stores).
pub fn parse_cheapshark_deals(list: &Value) -> Vec<CatalogItem> {
    let Some(deals) = list.as_array() else { return Vec::new() };
    let mut order: Vec<String> = Vec::new();
    let mut by_game: HashMap<String, CatalogItem> = HashMap::new();
    for d in deals {
        let game = str_of(d, "gameID");
        if game.is_empty() {
            continue;
        }
        let steam = str_of(d, "steamAppID");
        let regular = num(d.get("normalPrice").unwrap_or(&Value::Null));
        let offer = CatalogOffer {
            store: store_name(&str_of(d, "storeID")).into(),
            price: num(d.get("salePrice").unwrap_or(&Value::Null)),
            regular,
            discount: num(d.get("savings").unwrap_or(&Value::Null)).round() as u32,
            currency: "USD".into(),
            url: format!("https://www.cheapshark.com/redirect?dealID={}", str_of(d, "dealID")),
        };
        let item = by_game.entry(game.clone()).or_insert_with(|| {
            order.push(game.clone());
            CatalogItem {
                id: format!("cs_{game}"),
                title: str_of(d, "title"),
                steam_appid: (!steam.is_empty() && steam != "null").then_some(steam),
                image: str_of(d, "thumb"),
                offers: Vec::new(),
                ..Default::default()
            }
        });
        if !item.offers.iter().any(|o| o.store == offer.store) {
            item.offers.push(offer);
        }
    }
    order
        .into_iter()
        .filter_map(|g| by_game.remove(&g))
        .map(|mut it| {
            it.offers.sort_by(|a, b| a.price.total_cmp(&b.price));
            it
        })
        .collect()
}

/// Steam's paged search (`json=1`): names and capsule URLs, the app id is in the URL.
pub fn parse_steam_search_page(v: &Value) -> Vec<CatalogItem> {
    let Some(items) = v.get("items").and_then(|i| i.as_array()) else { return Vec::new() };
    items
        .iter()
        .filter_map(|it| {
            let logo = str_of(it, "logo");
            let appid = appid_from_asset_url(&logo)?;
            Some(CatalogItem {
                id: format!("steam_{appid}"),
                title: str_of(it, "name"),
                image: logo,
                offers: vec![CatalogOffer {
                    store: "Steam".into(),
                    price: -1.0,
                    regular: -1.0,
                    discount: 0,
                    currency: String::new(),
                    url: steam_url(&appid),
                }],
                steam_appid: Some(appid),
                ..Default::default()
            })
        })
        .collect()
}

/// Runs three requests at once.
async fn join3<A, B, C>(a: A, b: B, c: C) -> (Option<Value>, Option<Value>, Option<Value>)
where
    A: std::future::Future<Output = Option<Value>> + Send + 'static,
    B: std::future::Future<Output = Option<Value>> + Send + 'static,
    C: std::future::Future<Output = Option<Value>> + Send + 'static,
{
    let (ta, tb) = (tauri::async_runtime::spawn(a), tauri::async_runtime::spawn(b));
    let c = c.await;
    (ta.await.ok().flatten(), tb.await.ok().flatten(), c)
}

fn lang() -> &'static str {
    if crate::i18n::is_french() { "french" } else { "english" }
}

static HOME_CACHE: Mutex<Option<(Instant, CatalogHome)>> = Mutex::new(None);

pub async fn home() -> CatalogHome {
    if let Some((at, h)) = HOME_CACHE.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        if at.elapsed() < Duration::from_secs(30 * 60) {
            return h.clone();
        }
    }
    let featured_url = format!("https://store.steampowered.com/api/featuredcategories?cc=FR&l={}", lang());
    let hoyo_task = tauri::async_runtime::spawn(get_json(HOYO_GAMES_URL));
    let (featured, free, deals) = join3(
        get_json(featured_url),
        get_json("https://www.cheapshark.com/api/1.0/deals?upperPrice=0&pageSize=40"),
        get_json("https://www.cheapshark.com/api/1.0/deals?onSale=1&sortBy=Deal%20Rating&pageSize=60&AAA=1"),
    )
    .await;
    let pick = |k: &str| featured.as_ref().and_then(|f| f.get(k)).map(parse_steam_featured).unwrap_or_default();
    let home = CatalogHome {
        free: free.as_ref().map(parse_cheapshark_deals).unwrap_or_default(),
        deals: deals.as_ref().map(parse_cheapshark_deals).unwrap_or_default(),
        top_sellers: pick("top_sellers"),
        new_releases: pick("new_releases"),
        specials: pick("specials"),
        launchers: {
            let mut l = launcher_items();
            if let Some(hoyo) = hoyo_task.await.ok().flatten() {
                l.extend(parse_hoyo_games(&hoyo));
            }
            l
        },
    };
    let complete = !home.top_sellers.is_empty() && !home.deals.is_empty();
    if complete {
        *HOME_CACHE.lock().unwrap_or_else(|e| e.into_inner()) = Some((Instant::now(), home.clone()));
    }
    home
}

/// One page (50 games) of the Steam catalog: `filter` is "topsellers",
/// "popularnew" or "" (relevance); `tag` a Steam tag id.
pub async fn browse(filter: &str, tag: Option<u32>, page: u32) -> Vec<CatalogItem> {
    if filter == "recomp" {
        let all = recomps().await;
        let start = (page as usize).saturating_mul(50);
        return all.iter().skip(start).take(50).cloned().collect();
    }
    if let Some(items) = browse_launcher(filter, page).await {
        return items;
    }
    let filter = match filter {
        "topsellers" | "popularnew" | "popularcomingsoon" => filter,
        _ => "topsellers",
    };
    let mut url = format!(
        "https://store.steampowered.com/search/results/?json=1&filter={filter}&start={}&count=50&cc=FR&l={}&category1=998",
        page.min(400) * 50,
        lang()
    );
    if let Some(t) = tag {
        url.push_str(&format!("&tags={t}"));
    }
    get_json(&url).await.map(|v| parse_steam_search_page(&v)).unwrap_or_default()
}

/// Search every store: Steam's catalog plus CheapShark's multi-store prices.
pub async fn search(term: &str) -> Vec<CatalogItem> {
    let term = term.trim();
    if term.len() < 2 {
        return Vec::new();
    }
    let q: String = url_encode(term);
    let search_url = format!("https://store.steampowered.com/api/storesearch/?term={q}&l={}&cc=FR", lang());
    let cs_url = format!("https://www.cheapshark.com/api/1.0/games?title={q}&limit=30");
    let steam_task = tauri::async_runtime::spawn(async move { get_json(search_url).await });
    let cs = get_json(&cs_url).await;
    let steam = steam_task.await.ok().flatten();

    let recomp_task = tauri::async_runtime::spawn(recomps());
    let gog_url = format!(
        "https://catalog.gog.com/v1/catalog?limit=12&query=like:{q}&productType=in:game,pack&countryCode=FR&currencyCode=EUR&locale=fr-FR"
    );
    let gog_task = tauri::async_runtime::spawn(get_json(gog_url));
    // Launchers and recomps first: the PC stores don't list them.
    let needle = norm_title(term);
    let matches = |i: &CatalogItem| norm_title(&i.title).contains(&needle) || (!i.subtitle.is_empty() && norm_title(&i.subtitle).contains(&needle));
    let mut out: Vec<CatalogItem> = launcher_items().into_iter().filter(|i| matches(i)).collect();
    if let Ok(all) = recomp_task.await {
        out.extend(all.iter().filter(|i| matches(i)).take(24).cloned());
    }
    if let Some(items) = steam.as_ref().and_then(|v| v.get("items")).and_then(|i| i.as_array()) {
        for it in items {
            let Some(id) = it.get("id").map(num).map(|n| n as u64).filter(|n| *n > 0) else { continue };
            let appid = id.to_string();
            let price = it.get("price");
            let offers = vec![CatalogOffer {
                store: "Steam".into(),
                price: price.map(|p| num(p.get("final").unwrap_or(&Value::Null)) / 100.0).unwrap_or(0.0),
                regular: price.map(|p| num(p.get("initial").unwrap_or(&Value::Null)) / 100.0).unwrap_or(0.0),
                discount: 0,
                currency: price.map(|p| str_of(p, "currency")).unwrap_or_default(),
                url: steam_url(&appid),
            }];
            out.push(CatalogItem {
                id: format!("steam_{appid}"),
                title: str_of(it, "name"),
                image: str_of(it, "tiny_image"),
                offers,
                steam_appid: Some(appid),
                ..Default::default()
            });
        }
    }
    if let Some(games) = cs.as_ref().and_then(|v| v.as_array()) {
        for g in games {
            let steam = str_of(g, "steamAppID");
            let steam = (!steam.is_empty() && steam != "null").then_some(steam);
            let cheapest = num(g.get("cheapest").unwrap_or(&Value::Null));
            let offer = CatalogOffer {
                store: crate::tr!("Meilleur prix", "Best price"),
                price: cheapest,
                regular: cheapest,
                discount: 0,
                currency: "USD".into(),
                url: format!("https://www.cheapshark.com/redirect?dealID={}", str_of(g, "cheapestDealID")),
            };
            if let Some(existing) = steam.as_ref().and_then(|s| out.iter_mut().find(|o| o.steam_appid.as_deref() == Some(s))) {
                existing.offers.push(offer);
                continue;
            }
            out.push(CatalogItem {
                id: format!("cs_{}", str_of(g, "gameID")),
                title: str_of(g, "external"),
                steam_appid: steam,
                image: str_of(g, "thumb"),
                offers: vec![offer],
                ..Default::default()
            });
        }
    }
    // GOG: its own games, or a GOG price for a game already listed.
    if let Some(gog) = gog_task.await.ok().flatten() {
        for item in parse_gog_catalog(&gog) {
            let key = norm_title(&item.title);
            match out.iter_mut().find(|o| norm_title(&o.title) == key) {
                Some(existing) => existing.offers.extend(item.offers),
                None => out.push(item),
            }
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Outside the PC stores: Riot, Battle.net, HoYoverse, and the recomps and PC
// ports listed by RecompLauncher.

struct LauncherGame {
    title: &'static str,
    source: &'static str,
    steam_appid: Option<&'static str>,
    image: &'static str,
    free: bool,
    /// Opens the game's page in its launcher (empty: none).
    launcher_uri: &'static str,
    web: &'static str,
}

const BNET_ART: &str = "https://bnetcmsus-a.akamaihd.net/cms/blog_header";

const LAUNCHER_GAMES: &[LauncherGame] = &[
    LauncherGame { title: "VALORANT", source: "riot", steam_appid: None, image: "https://media.valorant-api.com/maps/7eaecc1b-4337-bbf6-6ab9-04b8f06b3319/splash.png", free: true, launcher_uri: "", web: "https://playvalorant.com/" },
    LauncherGame { title: "League of Legends", source: "riot", steam_appid: None, image: "https://ddragon.leagueoflegends.com/cdn/img/champion/splash/Jinx_0.jpg", free: true, launcher_uri: "", web: "https://www.leagueoflegends.com/" },
    LauncherGame { title: "Teamfight Tactics", source: "riot", steam_appid: None, image: "https://ddragon.leagueoflegends.com/cdn/img/champion/splash/Ahri_0.jpg", free: true, launcher_uri: "", web: "https://teamfighttactics.leagueoflegends.com/" },
    LauncherGame { title: "Legends of Runeterra", source: "riot", steam_appid: None, image: "https://cmsassets.rgpub.io/sanity/images/dsfx7636/news/1a0c19d7924f8498e704f5c7e982b1d707f3f9a0-1920x1080.jpg", free: true, launcher_uri: "", web: "https://playruneterra.com/" },
    LauncherGame { title: "2XKO", source: "riot", steam_appid: None, image: "https://cmsassets.rgpub.io/sanity/images/dsfx7636/news/a7a265f2268f45a3d74b76e3f08c4cc1d3f5ee5d-1920x1080.jpg", free: true, launcher_uri: "", web: "https://2xko.riotgames.com/" },
    LauncherGame { title: "Overwatch 2", source: "battlenet", steam_appid: Some("2357570"), image: "", free: true, launcher_uri: "battlenet://Pro", web: "https://overwatch.blizzard.com/" },
    LauncherGame { title: "Diablo IV", source: "battlenet", steam_appid: Some("2344520"), image: "", free: false, launcher_uri: "battlenet://Fen", web: "https://diablo4.blizzard.com/" },
    LauncherGame { title: "Call of Duty", source: "battlenet", steam_appid: Some("1938090"), image: "", free: true, launcher_uri: "", web: "https://www.callofduty.com/" },
    LauncherGame { title: "Hearthstone", source: "battlenet", steam_appid: None, image: "o0/O0G0Q74X1M6A1584479264784.jpg", free: true, launcher_uri: "battlenet://WTCG", web: "https://hearthstone.blizzard.com/" },
    LauncherGame { title: "World of Warcraft", source: "battlenet", steam_appid: None, image: "2g/2G409142M9P31724782461449.jpg", free: false, launcher_uri: "battlenet://WoW", web: "https://worldofwarcraft.blizzard.com/" },
    LauncherGame { title: "StarCraft II", source: "battlenet", steam_appid: None, image: "x4/X492694787531521057435197.jpg", free: true, launcher_uri: "battlenet://S2", web: "https://starcraft2.blizzard.com/" },
    LauncherGame { title: "Diablo III", source: "battlenet", steam_appid: None, image: "", free: false, launcher_uri: "battlenet://D3", web: "https://diablo3.blizzard.com/" },
    LauncherGame { title: "Diablo II: Resurrected", source: "battlenet", steam_appid: None, image: "", free: false, launcher_uri: "battlenet://OSI", web: "https://diablo2.blizzard.com/" },
    LauncherGame { title: "Warcraft III: Reforged", source: "battlenet", steam_appid: None, image: "", free: false, launcher_uri: "battlenet://W3", web: "https://playwarcraft3.com/" },
    LauncherGame { title: "Heroes of the Storm", source: "battlenet", steam_appid: None, image: "", free: true, launcher_uri: "battlenet://Hero", web: "https://heroesofthestorm.blizzard.com/" },
    LauncherGame { title: "Grand Theft Auto V", source: "rockstar", steam_appid: Some("271590"), image: "", free: false, launcher_uri: "", web: "https://www.rockstargames.com/gta-v" },
    LauncherGame { title: "Red Dead Redemption 2", source: "rockstar", steam_appid: Some("1174180"), image: "", free: false, launcher_uri: "", web: "https://www.rockstargames.com/reddeadredemption2" },
    LauncherGame { title: "Red Dead Redemption", source: "rockstar", steam_appid: Some("2668510"), image: "", free: false, launcher_uri: "", web: "https://www.rockstargames.com/reddeadredemption" },
    LauncherGame { title: "Grand Theft Auto: The Trilogy", source: "rockstar", steam_appid: Some("1546990"), image: "", free: false, launcher_uri: "", web: "https://www.rockstargames.com/gta-trilogy" },
    LauncherGame { title: "Grand Theft Auto IV", source: "rockstar", steam_appid: Some("12210"), image: "", free: false, launcher_uri: "", web: "https://www.rockstargames.com/IV" },
    LauncherGame { title: "Max Payne 3", source: "rockstar", steam_appid: Some("204100"), image: "", free: false, launcher_uri: "", web: "https://www.rockstargames.com/maxpayne3" },
    LauncherGame { title: "L.A. Noire", source: "rockstar", steam_appid: Some("110800"), image: "", free: false, launcher_uri: "", web: "https://www.rockstargames.com/lanoire" },
    LauncherGame { title: "Bully: Scholarship Edition", source: "rockstar", steam_appid: Some("12200"), image: "", free: false, launcher_uri: "", web: "https://www.rockstargames.com/bully" },
    LauncherGame { title: "Wuthering Waves", source: "kurogames", steam_appid: Some("3513350"), image: "", free: true, launcher_uri: "", web: "https://wutheringwaves.kurogames.com/" },
    LauncherGame { title: "Punishing: Gray Raven", source: "kurogames", steam_appid: Some("4125930"), image: "", free: true, launcher_uri: "", web: "https://pgr.kurogames-global.com/" },
    LauncherGame { title: "Fortnite OG (Retrac)", source: "retrac", steam_appid: None, image: "", free: true, launcher_uri: "", web: "https://retrac.site/" },
];

fn launcher_store_name(source: &str) -> &'static str {
    match source {
        "riot" => "Riot Games",
        "battlenet" => "Battle.net",
        "rockstar" => "Rockstar Games",
        "kurogames" => "Kuro Games",
        "retrac" => "Retrac",
        _ => "Store",
    }
}

fn launcher_items() -> Vec<CatalogItem> {
    LAUNCHER_GAMES
        .iter()
        .map(|g| {
            let store = launcher_store_name(g.source);
            let price = if g.free { 0.0 } else { -1.0 };
            let mut offers = Vec::new();
            if !g.launcher_uri.is_empty() {
                offers.push(CatalogOffer { store: crate::tr!("Ouvrir dans {store}", "Open in {store}"), price, regular: price, currency: String::new(), url: g.launcher_uri.to_string(), ..Default::default() });
            }
            offers.push(CatalogOffer { store: crate::tr!("Site officiel ({store})", "Official site ({store})"), price, regular: price, currency: String::new(), url: g.web.to_string(), ..Default::default() });
            if let Some(appid) = g.steam_appid {
                offers.push(CatalogOffer { store: "Steam".into(), price: -1.0, regular: -1.0, url: steam_url(appid), ..Default::default() });
            }
            let image = if g.image.starts_with("https://") || g.image.is_empty() { g.image.to_string() } else { format!("{BNET_ART}/{}", g.image) };
            CatalogItem {
                id: format!("{}_{}", g.source, norm_title(g.title)),
                title: g.title.to_string(),
                steam_appid: g.steam_appid.map(str::to_string),
                image,
                offers,
                source: g.source.to_string(),
                note: if g.source == "retrac" {
                    crate::tr!(
                        "Projet de fans non officiel (serveur privé Fortnite), sans lien avec Epic Games. Son installateur a déjà été signalé par un antivirus en ligne : télécharge-le uniquement depuis son site officiel, à tes risques.",
                        "Unofficial fan project (Fortnite private server), not affiliated with Epic Games. Its installer has been flagged by an online antivirus scan: only download it from its official site, at your own risk."
                    )
                } else {
                    String::new()
                },
                ..Default::default()
            }
        })
        .collect()
}

/// One page (48) of GOG's whole catalog, most popular first.
pub fn parse_gog_catalog(v: &Value) -> Vec<CatalogItem> {
    let Some(products) = v.get("products").and_then(|p| p.as_array()) else { return Vec::new() };
    products
        .iter()
        .filter_map(|p| {
            let title = str_of(p, "title");
            if title.is_empty() {
                return None;
            }
            let price = p.get("price");
            let money = |k: &str| price.and_then(|x| x.get(k)).and_then(|m| m.get("amount")).map(num);
            let final_price = money("finalMoney").unwrap_or(-1.0);
            let regular = money("baseMoney").unwrap_or(final_price);
            let discount = price
                .and_then(|x| x.get("discount"))
                .and_then(|d| d.as_str())
                .map(|d| d.trim_matches(|c: char| !c.is_ascii_digit()).parse::<u32>().unwrap_or(0))
                .unwrap_or(0);
            let currency = price
                .and_then(|x| x.get("finalMoney"))
                .map(|m| str_of(m, "currency"))
                .unwrap_or_default();
            Some(CatalogItem {
                id: format!("gog_{}", str_of(p, "id")),
                title,
                image: [str_of(p, "coverVertical"), str_of(p, "coverHorizontal")].into_iter().find(|u| u.starts_with("https://")).unwrap_or_default(),
                offers: vec![CatalogOffer {
                    store: "GOG".into(),
                    price: final_price,
                    regular,
                    discount,
                    currency,
                    url: str_of(p, "storeLink"),
                }],
                ..Default::default()
            })
        })
        .collect()
}

/// One page of a launcher's whole catalog. `source`: "epic", "gog",
/// "ubisoft" (fetched) or a curated launcher ("riot", "battlenet",
/// "rockstar", "kurogames", "retrac", "hoyo").
async fn browse_launcher(source: &str, page: u32) -> Option<Vec<CatalogItem>> {
    let cheapshark_store = match source {
        "epic" => Some(25),
        "ubisoft" => Some(13),
        _ => None,
    };
    if let Some(store) = cheapshark_store {
        let url = format!("https://www.cheapshark.com/api/1.0/deals?storeID={store}&pageSize=60&pageNumber={}&sortBy=Reviews", page.min(49));
        return Some(get_json(url).await.map(|v| parse_cheapshark_deals(&v)).unwrap_or_default());
    }
    match source {
        "gog" => {
            let url = format!(
                "https://catalog.gog.com/v1/catalog?limit=48&page={}&order=desc:trending&productType=in:game,pack&countryCode=FR&currencyCode=EUR&locale=fr-FR",
                page + 1
            );
            Some(get_json(url).await.map(|v| parse_gog_catalog(&v)).unwrap_or_default())
        }
        "hoyo" => Some(if page == 0 { get_json(HOYO_GAMES_URL).await.map(|v| parse_hoyo_games(&v)).unwrap_or_default() } else { Vec::new() }),
        "riot" | "battlenet" | "rockstar" | "kurogames" | "retrac" => {
            Some(if page == 0 { launcher_items().into_iter().filter(|i| i.source == source).collect() } else { Vec::new() })
        }
        _ => None,
    }
}

const HOYO_GAMES_URL: &str = "https://sg-hyp-api.hoyoverse.com/hyp/hyp-connect/api/getGames?launcher_id=VYTpXlbWo8&language=en-us";

/// HoYoPlay's public game list (Genshin, Star Rail, ZZZ, Honkai 3rd…).
pub fn parse_hoyo_games(v: &Value) -> Vec<CatalogItem> {
    let Some(games) = v.pointer("/data/games").and_then(|g| g.as_array()) else { return Vec::new() };
    games
        .iter()
        .filter_map(|g| {
            let d = g.get("display")?;
            let title = d.get("name").and_then(|n| n.as_str())?.trim().to_string();
            let url = |k: &str| d.get(k).and_then(|x| x.get("url")).and_then(|u| u.as_str()).unwrap_or_default().to_string();
            Some(CatalogItem {
                id: format!("hoyo_{}", str_of(g, "biz")),
                image: [url("background"), url("thumbnail")].into_iter().find(|u| !u.is_empty()).unwrap_or_default(),
                offers: vec![CatalogOffer {
                    store: "HoYoPlay".into(),
                    price: 0.0,
                    regular: 0.0,
                    url: "https://hoyoplay.hoyoverse.com/".into(),
                    ..Default::default()
                }],
                source: "hoyo".into(),
                title,
                ..Default::default()
            })
        })
        .collect()
}

/// RecompLauncher's catalog, most downloaded first.
pub fn parse_recomp_catalog(v: &Value) -> Vec<CatalogItem> {
    let Some(apps) = v.get("apps").and_then(|a| a.as_array()) else { return Vec::new() };
    let mut list: Vec<(f64, CatalogItem)> = apps
        .iter()
        .filter_map(|a| {
            let id = str_of(a, "id");
            let name = str_of(a, "name");
            if id.is_empty() || name.is_empty() {
                return None;
            }
            let image = ["project_cover", "cover", "project_grid", "hero"]
                .iter()
                .map(|k| str_of(a, k))
                .find(|u| u.starts_with("https://"))
                .unwrap_or_default();
            let item = CatalogItem {
                id: format!("recomp_{id}"),
                title: name,
                subtitle: str_of(a, "game"),
                image,
                offers: vec![CatalogOffer {
                    store: "RecompLauncher".into(),
                    price: 0.0,
                    regular: 0.0,
                    url: format!("https://recomplauncher.com/game/{id}"),
                    ..Default::default()
                }],
                source: "recomp".into(),
                note: crate::tr!(
                    "Gratuit et open source. Il faut ton propre exemplaire du jeu original.",
                    "Free and open source. You need your own copy of the original game."
                ),
                ..Default::default()
            };
            Some((a.get("downloads").map(num).unwrap_or(0.0), item))
        })
        .collect();
    list.sort_by(|a, b| b.0.total_cmp(&a.0));
    list.into_iter().map(|(_, i)| i).collect()
}

type RecompCache = Option<(Instant, std::sync::Arc<Vec<CatalogItem>>)>;
static RECOMP_CACHE: Mutex<RecompCache> = Mutex::new(None);

/// The recomp catalog (13 MB of JSON), fetched once every 6 hours.
pub async fn recomps() -> std::sync::Arc<Vec<CatalogItem>> {
    if let Some((at, list)) = RECOMP_CACHE.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        if at.elapsed() < Duration::from_secs(6 * 3600) {
            return list.clone();
        }
    }
    let list = std::sync::Arc::new(get_json("https://recomplauncher.com/pc-catalog.json").await.map(|v| parse_recomp_catalog(&v)).unwrap_or_default());
    if !list.is_empty() {
        *RECOMP_CACHE.lock().unwrap_or_else(|e| e.into_inner()) = Some((Instant::now(), list.clone()));
    }
    list
}

fn norm_title(s: &str) -> String {
    s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect()
}

fn url_encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            b' ' => "+".to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_store_payloads() {
        let featured: Value = serde_json::from_str(
            r#"{"items":[{"id":5275590,"name":"Dirt Town","discount_percent":20,"original_price":2449,"final_price":1959,"currency":"EUR","large_capsule_image":"x"},{"id":5275590,"name":"dup","final_price":1}]}"#,
        )
        .unwrap();
        let f = parse_steam_featured(&featured);
        assert_eq!(f.len(), 1);
        assert_eq!((f[0].offers[0].price, f[0].offers[0].discount), (19.59, 20));

        let deals: Value = serde_json::from_str(
            r#"[{"gameID":"1","title":"Game","storeID":"3","salePrice":"2.91","normalPrice":"69.99","savings":"95.8","dealID":"a","steamAppID":"315210","thumb":"t"},
                {"gameID":"1","title":"Game","storeID":"25","salePrice":"1.00","normalPrice":"69.99","savings":"98.6","dealID":"b","steamAppID":"315210","thumb":"t"},
                {"gameID":"2","title":"Free","storeID":"25","salePrice":"0.00","normalPrice":"9.99","savings":"100","dealID":"c","steamAppID":null,"thumb":"t"}]"#,
        )
        .unwrap();
        let d = parse_cheapshark_deals(&deals);
        assert_eq!(d.len(), 2);
        assert_eq!(d[0].offers.len(), 2);
        assert_eq!(d[0].offers[0].store, "Epic Games");
        assert_eq!(d[1].steam_appid, None);

        let page: Value = serde_json::from_str(
            r#"{"items":[{"name":"Warframe","logo":"https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/230410/40ee/capsule_sm_120.jpg?t=1"}]}"#,
        )
        .unwrap();
        assert_eq!(parse_steam_search_page(&page)[0].steam_appid.as_deref(), Some("230410"));
        assert_eq!(url_encode("elden ring:é"), "elden+ring%3A%C3%A9");
    }

    /// Network: `cargo test -- --ignored catalog_live --nocapture`
    #[test]
    #[ignore]
    fn catalog_live() {
        use tauri::async_runtime::block_on as rt;
        let h = rt(home());
        println!("free {} deals {} top {} new {} specials {}", h.free.len(), h.deals.len(), h.top_sellers.len(), h.new_releases.len(), h.specials.len());
        println!("browse {}", rt(browse("topsellers", Some(19), 1)).len());
        println!("launchers {}", h.launchers.iter().map(|i| i.title.as_str()).collect::<Vec<_>>().join(", "));
        for src in ["epic", "gog", "ubisoft", "rockstar", "kurogames", "retrac"] {
            let items = rt(browse(src, None, 0));
            println!("{src}: {} e.g. {:?}", items.len(), items.iter().take(3).map(|i| (&i.title, i.offers.first().map(|o| o.price))).collect::<Vec<_>>());
        }
        let r = rt(browse("recomp", None, 0));
        println!("recomps page 0: {} first {:?}", r.len(), r.iter().take(5).map(|i| (&i.title, &i.subtitle)).collect::<Vec<_>>());
        for i in rt(search("zelda")).iter().take(6) {
            println!("zelda: {} [{}] {}", i.title, i.source, i.subtitle);
        }
        for i in rt(search("hollow knight")).iter().take(5) {
            println!("{} {:?} {:?}", i.title, i.steam_appid, i.offers.iter().map(|o| (&o.store, o.price)).collect::<Vec<_>>());
        }
    }
}
