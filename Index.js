
const express = require('express');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const app = express();
const port = 3030;

// Middleware
app.use(express.json());

// ไฟล์เก็บประวัติ
const HISTORY_FILE = path.join(__dirname, 'watch_history.json');

// ฟังก์ชันอ่านประวัติ
function getHistory() {
  try {
    if (fs.existsSync(HISTORY_FILE)) {
      return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
    }
  } catch (error) {
    console.error('Error reading history:', error);
  }
  return [];
}

// ฟังก์ชันบันทึกประวัติ
function saveHistory(seriesData, currentEpisode = 1) {
  try {
    let history = getHistory();
    
    // ลบรายการเดิมถ้ามี
    history = history.filter(item => item.series_id !== seriesData.series_id);
    
    // เพิ่มรายการใหม่ไว้ด้านหน้า
    history.unshift({
      series_id: seriesData.series_id,
      title: seriesData.title,
      thumbnail: seriesData.episodes[0]?.thumbnail || '',
      total_episodes: seriesData.episodes.length,
      last_episode: currentEpisode,
      last_watched: new Date().toISOString()
    });
    
    // เก็บแค่ 50 รายการล่าสุด
    history = history.slice(0, 50);
    
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2));
  } catch (error) {
    console.error('Error saving history:', error);
  }
}

// ฟังก์ชันแยกข้อมูล episodes จาก HTML
function extractSeriesData(html, seriesId) {
  try {
    const seriesDataMatch = html.match(/const\s+seriesData\s*=\s*(\{[\s\S]*?\});/);
    
    if (seriesDataMatch && seriesDataMatch[1]) {
      const seriesData = JSON.parse(seriesDataMatch[1]);
      // เพิ่ม series_id เข้าไปในข้อมูล
      seriesData.series_id = seriesId;
      return seriesData;
    }
    
    return null;
  } catch (error) {
    console.error('Error parsing series data:', error);
    return null;
  }
}

// API: ดึงข้อมูลซีรีส์
app.get('/api/series/:seriesId', async (req, res) => {
  const { seriesId } = req.params;
  
  try {
    const response = await axios.get('https://rongyok.com/watch/', {
      params: { series_id: seriesId, ep: '1' },
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'th,en;q=0.9',
        'Referer': 'https://rongyok.com/',
      },
      timeout: 15000,
    });

    const seriesData = extractSeriesData(response.data, seriesId);
    
    if (seriesData) {
      saveHistory(seriesData);
      res.json({ success: true, data: seriesData });
    } else {
      res.json({ success: false, error: 'ไม่พบข้อมูลซีรีส์' });
    }
  } catch (error) {
    res.json({ success: false, error: error.message });
  }
});

// API: ดึงประวัติการดู
app.get('/api/history', (req, res) => {
  res.json({ success: true, data: getHistory() });
});

// API: ดึงรายการซีรีส์ทั้งหมด
app.get('/api/category', async (req, res) => {
  try {
    const response = await axios.get('https://rongyok.com/category', {
      params: { category: 'all' },
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'th,en;q=0.9',
        'Referer': 'https://rongyok.com/',
      },
      timeout: 15000,
    });

    // ลองหลายวิธีในการแยกข้อมูล
    let seriesList = null;
    
    // วิธีที่ 1: หา allSeries
    let match = response.data.match(/var\s+allSeries\s*=\s*(\[[\s\S]*?\]);/);
    if (!match) {
      // วิธีที่ 2: หา seriesData
      match = response.data.match(/const\s+seriesData\s*=\s*(\[[\s\S]*?\]);/);
    }
    if (!match) {
      // วิธีที่ 3: หาจาก script tag ใดๆ ที่มี array
      match = response.data.match(/=\s*(\[\s*\{\s*"id"[\s\S]*?\}\s*\])\s*;/);
    }
    
    if (match && match[1]) {
      try {
        seriesList = JSON.parse(match[1]);
      } catch (e) {
        console.error('JSON parse error:', e);
      }
    }
    
    if (seriesList && seriesList.length > 0) {
      res.json({ success: true, data: seriesList });
    } else {
      // ส่งข้อมูล HTML กลับไปให้ debug
      console.log('Cannot find series data in response');
      res.json({ success: false, error: 'ไม่พบข้อมูลซีรีส์', debug: response.data.substring(0, 500) });
    }
  } catch (error) {
    console.error('Category API error:', error);
    res.json({ success: false, error: error.message });
  }
});

// API: ค้นหาซีรีส์
app.get('/api/search', async (req, res) => {
  const { q } = req.query;
  
  if (!q) {
    return res.json({ success: false, error: 'กรุณาระบุคำค้นหา' });
  }

  try {
    // ถ้าเป็นตัวเลข ให้โหลดซีรีส์ตรงๆ
    if (/^\d+$/.test(q)) {
      return res.redirect(`/api/series/${q}`);
    }

    const response = await axios.get('https://rongyok.com/search.php', {
      params: { q },
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'th,en;q=0.9',
        'Referer': 'https://rongyok.com/',
      },
      timeout: 15000,
    });

    // ลองหาข้อมูลหลายรูปแบบ
    let results = [];
    
    // ลองหาจาก class="series-card" หรือ HTML elements
    const cardMatches = response.data.matchAll(/data-series-id="(\d+)"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"[\s\S]*?<h3[^>]*>([^<]+)<\/h3>/g);
    
    for (const match of cardMatches) {
      results.push({
        id: match[1],
        poster_url: match[2],
        title: match[3].trim(),
        description: ''
      });
    }
    
    res.json({ success: true, data: results });
  } catch (error) {
    console.error('Search API error:', error);
    res.json({ success: false, error: error.message });
  }
});

// API: อัพเดทตอนที่ดู
app.post('/api/update-episode', (req, res) => {
  const { series_id, episode } = req.body;
  
  try {
    let history = getHistory();
    const index = history.findIndex(item => item.series_id === series_id);
    
    if (index !== -1) {
      history[index].last_episode = episode;
      history[index].last_watched = new Date().toISOString();
      
      // ย้ายไปด้านหน้าสุด
      const item = history.splice(index, 1)[0];
      history.unshift(item);
      
      fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2));
      res.json({ success: true });
    } else {
      res.json({ success: false, error: 'ไม่พบรายการ' });
    }
  } catch (error) {
    res.json({ success: false, error: error.message });
  }
});

// Route หน้าหลัก
app.get('/', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
        <meta name="apple-mobile-web-app-capable" content="yes">
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
        <meta name="theme-color" content="#0a0a0a">
        <title>DramaHub - ดูซีรีส์ออนไลน์</title>
        <link href="https://fonts.googleapis.com/css2?family=Prompt:wght@300;400;500;600;700&display=swap" rel="stylesheet">
        <style>
            * {
                margin: 0;
                padding: 0;
                box-sizing: border-box;
                -webkit-tap-highlight-color: transparent;
            }

            body {
                font-family: 'Prompt', sans-serif;
                background: #0a0a0a;
                color: #fff;
                overflow-x: hidden;
            }

            /* Home Screen */
            .home-screen {
                min-height: 100vh;
                padding: 0 0 80px 0;
            }

            .home-header {
                position: sticky;
                top: 0;
                background: linear-gradient(180deg, #0a0a0a 0%, rgba(10,10,10,0.95) 100%);
                padding: max(15px, env(safe-area-inset-top)) 20px 15px;
                z-index: 100;
                backdrop-filter: blur(10px);
            }

            .logo-section {
                display: flex;
                align-items: center;
                gap: 8px;
                margin-bottom: 15px;
            }

            .logo {
                font-size: 24px;
                font-weight: 700;
                background: linear-gradient(135deg, #ff4757 0%, #ff6b7a 100%);
                -webkit-background-clip: text;
                -webkit-text-fill-color: transparent;
            }

            .search-container {
                display: flex;
                gap: 10px;
            }

            .search-input {
                flex: 1;
                padding: 12px 16px;
                background: rgba(255,255,255,0.05);
                border: 1px solid rgba(255,255,255,0.1);
                border-radius: 12px;
                color: white;
                font-size: 14px;
                font-family: 'Prompt', sans-serif;
                transition: all 0.3s;
            }

            .search-input:focus {
                outline: none;
                background: rgba(255,255,255,0.08);
                border-color: #ff4757;
            }

            .search-btn {
                background: linear-gradient(135deg, #ff4757 0%, #ff6b7a 100%);
                border: none;
                border-radius: 12px;
                padding: 0 24px;
                display: flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                font-weight: 600;
                color: white;
                font-size: 14px;
                transition: transform 0.2s;
            }

            .search-btn:active {
                transform: scale(0.95);
            }

            .content-section {
                padding: 20px;
            }

            .section-title {
                font-size: 18px;
                font-weight: 600;
                margin-bottom: 15px;
                color: #fff;
            }

            .series-grid {
                display: grid;
                grid-template-columns: repeat(2, 1fr);
                gap: 15px;
            }

            .series-card {
                background: rgba(255,255,255,0.03);
                border-radius: 12px;
                overflow: hidden;
                cursor: pointer;
                transition: all 0.3s;
                border: 1px solid rgba(255,255,255,0.05);
            }

            .series-card:active {
                transform: scale(0.97);
                background: rgba(255,255,255,0.05);
            }

            .series-thumbnail {
                width: 100%;
                aspect-ratio: 16/9;
                background: linear-gradient(135deg, #1a1a1a 0%, #2a2a2a 100%);
                position: relative;
                overflow: hidden;
            }

            .series-thumbnail img {
                width: 100%;
                height: 100%;
                object-fit: cover;
            }

            .series-thumbnail video {
                width: 100%;
                height: 100%;
                object-fit: cover;
                position: absolute;
                top: 0;
                left: 0;
            }

            .series-thumbnail::before {
                content: '';
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                background: linear-gradient(to top, rgba(0,0,0,0.6) 0%, transparent 50%);
                z-index: 1;
            }

            .episode-badge {
                position: absolute;
                bottom: 8px;
                right: 8px;
                background: rgba(255,71,87,0.9);
                padding: 4px 10px;
                border-radius: 6px;
                font-size: 11px;
                font-weight: 600;
                z-index: 2;
            }

            .series-info {
                padding: 12px;
            }

            .series-title {
                font-size: 14px;
                font-weight: 600;
                margin-bottom: 4px;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            }

            .series-meta {
                font-size: 12px;
                color: rgba(255,255,255,0.6);
            }

            .empty-state {
                text-align: center;
                padding: 60px 20px;
                color: rgba(255,255,255,0.5);
            }

            .empty-icon {
                font-size: 64px;
                margin-bottom: 16px;
                opacity: 0.3;
            }

            /* Player Screen */
            .player-screen {
                display: none;
                position: fixed;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                background: #000;
                z-index: 1000;
            }

            .player-screen.active {
                display: block;
            }

            .video-container {
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                overflow-y: scroll;
                scroll-snap-type: y mandatory;
                -webkit-overflow-scrolling: touch;
                scrollbar-width: none;
            }

            .video-container::-webkit-scrollbar {
                display: none;
            }

            .video-item {
                position: relative;
                height: 100vh;
                height: 100dvh;
                scroll-snap-align: start;
                display: flex;
                align-items: center;
                justify-content: center;
                background: #000;
            }

            video {
                width: 100%;
                height: 100%;
                object-fit: contain;
            }

            .video-loading {
                position: absolute;
                top: 50%;
                left: 50%;
                transform: translate(-50%, -50%);
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 16px;
                z-index: 5;
            }

            .video-loading.hidden {
                display: none;
            }

            .loading-spinner {
                width: 50px;
                height: 50px;
                border: 4px solid rgba(255,255,255,0.1);
                border-top: 4px solid #ff4757;
                border-radius: 50%;
                animation: spin 1s linear infinite;
            }

            @keyframes spin {
                0% { transform: rotate(0deg); }
                100% { transform: rotate(360deg); }
            }

            .loading-text {
                color: rgba(255,255,255,0.7);
                font-size: 14px;
            }

            .player-header {
                position: fixed;
                top: 0;
                left: 0;
                right: 0;
                background: linear-gradient(180deg, rgba(0,0,0,0.8) 0%, transparent 100%);
                padding: max(10px, env(safe-area-inset-top)) 15px 10px;
                z-index: 100;
                display: flex;
                align-items: center;
                gap: 12px;
                opacity: 1;
                transition: opacity 0.3s;
            }

            .player-header.hidden {
                opacity: 0;
                pointer-events: none;
            }

            .back-btn {
                width: 36px;
                height: 36px;
                background: rgba(255,255,255,0.2);
                border: none;
                border-radius: 50%;
                display: flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                backdrop-filter: blur(10px);
            }

            .player-title {
                flex: 1;
                font-size: 16px;
                font-weight: 600;
            }

            .video-controls {
                position: absolute;
                bottom: 0;
                left: 0;
                right: 0;
                padding: 20px;
                padding-bottom: calc(20px + env(safe-area-inset-bottom));
                background: linear-gradient(to top, rgba(0,0,0,0.8) 0%, transparent 100%);
                z-index: 10;
                opacity: 1;
                transition: opacity 0.3s;
            }

            .video-controls.hidden {
                opacity: 0;
                pointer-events: none;
            }

            .episode-info {
                margin-bottom: 15px;
            }

            .episode-number {
                display: inline-block;
                background: #ff4757;
                padding: 6px 16px;
                border-radius: 15px;
                font-size: 14px;
                font-weight: 600;
                margin-bottom: 8px;
            }

            .control-bar {
                display: flex;
                align-items: center;
                gap: 12px;
            }

            .control-btn {
                background: rgba(255,255,255,0.2);
                border: none;
                border-radius: 50%;
                width: 45px;
                height: 45px;
                display: flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                backdrop-filter: blur(10px);
                flex-shrink: 0;
            }

            .progress-container {
                flex: 1;
                display: flex;
                align-items: center;
                gap: 8px;
            }

            .time {
                font-size: 12px;
                color: rgba(255,255,255,0.9);
                min-width: 40px;
            }

            .progress-bar {
                flex: 1;
                height: 4px;
                background: rgba(255,255,255,0.3);
                border-radius: 2px;
                position: relative;
                cursor: pointer;
            }

            .progress-fill {
                height: 100%;
                background: #ff4757;
                border-radius: 2px;
                width: 0%;
                transition: width 0.1s;
            }

            .side-actions {
                position: absolute;
                right: 15px;
                bottom: 150px;
                display: flex;
                flex-direction: column;
                gap: 20px;
                z-index: 11;
                opacity: 1;
                transition: opacity 0.3s;
            }

            .side-actions.hidden {
                opacity: 0;
                pointer-events: none;
            }

            .action-btn {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 4px;
                background: rgba(0,0,0,0.6);
                padding: 10px;
                border-radius: 50%;
                cursor: pointer;
                backdrop-filter: blur(10px);
            }

            .action-btn span {
                font-size: 10px;
            }

            .episode-modal {
                position: fixed;
                bottom: -100%;
                left: 0;
                right: 0;
                height: 70vh;
                background: #1a1a1a;
                border-radius: 20px 20px 0 0;
                z-index: 200;
                transition: bottom 0.3s ease;
                display: flex;
                flex-direction: column;
            }

            .episode-modal.active {
                bottom: 0;
            }

            .modal-header {
                padding: 20px;
                border-bottom: 1px solid rgba(255,255,255,0.1);
                display: flex;
                align-items: center;
                justify-content: space-between;
            }

            .modal-title {
                font-size: 18px;
                font-weight: 600;
            }

            .close-btn {
                width: 35px;
                height: 35px;
                background: rgba(255,255,255,0.1);
                border: none;
                border-radius: 50%;
                display: flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
            }

            .episode-grid {
                flex: 1;
                padding: 15px;
                padding-bottom: calc(15px + env(safe-area-inset-bottom));
                display: grid;
                grid-template-columns: repeat(4, 1fr);
                gap: 10px;
                overflow-y: auto;
            }

            .episode-item {
                aspect-ratio: 1;
                background: rgba(255,255,255,0.05);
                border-radius: 10px;
                display: flex;
                align-items: center;
                justify-content: center;
                font-weight: 600;
                cursor: pointer;
                border: 2px solid transparent;
                transition: all 0.2s;
            }

            .episode-item.current {
                background: #ff4757;
                border-color: #ff4757;
            }

            .backdrop {
                position: fixed;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                background: rgba(0,0,0,0.8);
                z-index: 199;
                opacity: 0;
                pointer-events: none;
                transition: opacity 0.3s;
            }

            .backdrop.active {
                opacity: 1;
                pointer-events: auto;
            }

            @media (orientation: landscape) {
                .episode-grid {
                    grid-template-columns: repeat(6, 1fr);
                }
            }

            @media (min-width: 768px) {
                .series-grid {
                    grid-template-columns: repeat(3, 1fr);
                }
            }

            @media (min-width: 1024px) {
                .series-grid {
                    grid-template-columns: repeat(4, 1fr);
                }
            }
        </style>
    </head>
    <body>
        <!-- Home Screen -->
        <div class="home-screen" id="homeScreen">
            <div class="home-header">
                <div class="logo-section">
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#ff4757" stroke-width="2">
                        <polygon points="5 3 19 12 5 21 5 3"></polygon>
                    </svg>
                    <div class="logo">DramaHub</div>
                </div>
                
                <div class="search-container">
                    <input type="text" class="search-input" id="seriesInput" placeholder="ค้นหาซีรีส์... (พิมพ์ชื่อหรือคำค้นหา)">
                    <button class="search-btn" onclick="searchSeries()">ค้นหา</button>
                </div>
            </div>

            <div class="content-section">
                <div class="section-title">ดูล่าสุด</div>
                <div class="series-grid" id="historyGrid"></div>
            </div>

            <div class="content-section">
                <div class="section-title" id="sectionTitle">ซีรีส์ทั้งหมด</div>
                <div class="series-grid" id="allSeriesGrid">
                    <div class="empty-state">
                        <div class="loading-spinner"></div>
                        <div style="margin-top: 16px;">กำลังโหลด...</div>
                    </div>
                </div>
            </div>
        </div>

        <!-- Player Screen -->
        <div class="player-screen" id="playerScreen">
            <div class="player-header" id="playerHeader">
                <button class="back-btn" onclick="backToHome()">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
                        <path d="M19 12H5M12 19l-7-7 7-7"/>
                    </svg>
                </button>
                <div class="player-title" id="playerTitle">DramaHub</div>
            </div>

            <div class="video-container" id="videoContainer"></div>

            <div class="backdrop" id="backdrop" onclick="closeEpisodeModal()"></div>
            <div class="episode-modal" id="episodeModal">
                <div class="modal-header">
                    <div class="modal-title">เลือกตอน</div>
                    <button class="close-btn" onclick="closeEpisodeModal()">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                </div>
                <div class="episode-grid" id="episodeGrid"></div>
            </div>
        </div>

        <script>
            let currentSeriesData = null;
            let currentEpisodeIndex = 0;
            let uiHideTimer = null;

            // โหลดประวัติเมื่อเปิดหน้า
            window.addEventListener('load', () => {
                loadHistory();
                loadAllSeries();
            });

            // โหลดรายการซีรีส์ทั้งหมด
            async function loadAllSeries() {
                document.getElementById('sectionTitle').textContent = 'ซีรีส์ทั้งหมด';
                document.getElementById('seriesInput').value = '';
                
                try {
                    const response = await fetch('/api/category');
                    const data = await response.json();

                    if (data.success && data.data.length > 0) {
                        renderAllSeries(data.data);
                    } else {
                        document.getElementById('allSeriesGrid').innerHTML = '<div class="empty-state"><div>ไม่พบข้อมูล</div></div>';
                    }
                } catch (error) {
                    console.error('Error loading series:', error);
                    document.getElementById('allSeriesGrid').innerHTML = '<div class="empty-state"><div>เกิดข้อผิดพลาด</div></div>';
                }
            }

            // แสดงซีรีส์ทั้งหมด
            function renderAllSeries(seriesList) {
                const grid = document.getElementById('allSeriesGrid');
                grid.innerHTML = '';

                seriesList.forEach(item => {
                    const card = document.createElement('div');
                    card.className = 'series-card';
                    card.onclick = () => loadSeriesById(item.id);
                    
                    const posterUrl = item.poster_url && item.poster_url.startsWith('http') 
                        ? item.poster_url 
                        : item.poster_url 
                        ? `https://rongyok.com/${item.poster_url}`
                        : '';
                    
                    const viewCount = item.view_count ? item.view_count.toLocaleString() + ' ครั้ง' : 'ใหม่';
                    const desc = item.description ? item.description.substring(0, 50) + '...' : 'ดูซีรีส์';
                    
                    card.innerHTML = `
                        <div class="series-thumbnail">
                            ${posterUrl ? `<img src="${posterUrl}" alt="${item.title}" onerror="this.style.display='none'">` : ''}
                            <div class="episode-badge">${viewCount}</div>
                        </div>
                        <div class="series-info">
                            <div class="series-title">${item.title}</div>
                            <div class="series-meta">${desc}</div>
                        </div>
                    `;
                    
                    grid.appendChild(card);
                });
            }

            // โหลดประวัติการดู
            async function loadHistory() {
                try {
                    const response = await fetch('/api/history');
                    const data = await response.json();

                    if (data.success && data.data.length > 0) {
                        renderHistory(data.data);
                    }
                } catch (error) {
                    console.error('Error loading history:', error);
                }
            }

            // แสดงประวัติ
            function renderHistory(history) {
                const grid = document.getElementById('historyGrid');
                
                if (history.length === 0) {
                    grid.innerHTML = '<div class="empty-state" style="grid-column: 1/-1;"><div class="empty-icon">📺</div><div>ยังไม่มีประวัติการดู</div></div>';
                    return;
                }
                
                grid.innerHTML = '';

                history.forEach(item => {
                    const card = document.createElement('div');
                    card.className = 'series-card';
                    card.onclick = () => loadSeriesById(item.series_id);
                    
                    const posterUrl = item.thumbnail.startsWith('http') 
                        ? item.thumbnail 
                        : \`https://rongyok.com/\${item.thumbnail}\`;
                    
                    card.innerHTML = \`
                        <div class="series-thumbnail">
                            <img src="\${posterUrl}" alt="\${item.title}" onerror="this.style.display='none'">
                            <div class="episode-badge">ตอนที่ \${item.last_episode}</div>
                        </div>
                        <div class="series-info">
                            <div class="series-title">\${item.title}</div>
                            <div class="series-meta">\${item.total_episodes} ตอน</div>
                        </div>
                    \`;
                    
                    grid.appendChild(card);
                });
            }

            // ค้นหาซีรีส์
            async function searchSeries() {
                const query = document.getElementById('seriesInput').value.trim();
                
                if (!query) {
                    loadAllSeries();
                    return;
                }

                // ถ้าเป็นตัวเลขให้โหลดตรงๆ
                if (/^\d+$/.test(query)) {
                    await loadSeriesById(query);
                    document.getElementById('seriesInput').value = '';
                    return;
                }

                // ค้นหาด้วยคำค้นหา
                document.getElementById('allSeriesGrid').innerHTML = '<div class="empty-state"><div class="loading-spinner"></div><div style="margin-top: 16px;">กำลังค้นหา...</div></div>';
                document.getElementById('sectionTitle').textContent = `ผลการค้นหา "${query}"`;

                try {
                    const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
                    const data = await response.json();

                    if (data.success && data.data.length > 0) {
                        renderAllSeries(data.data);
                    } else {
                        document.getElementById('allSeriesGrid').innerHTML = `
                            <div class="empty-state" style="grid-column: 1/-1;">
                                <div class="empty-icon">🔍</div>
                                <div>ไม่พบผลการค้นหา "${query}"</div>
                                <div style="margin-top: 8px; font-size: 13px;">ลองค้นหาด้วยคำอื่นหรือใส่รหัสซีรีส์</div>
                            </div>
                        `;
                    }
                } catch (error) {
                    console.error('Search error:', error);
                    document.getElementById('allSeriesGrid').innerHTML = `
                        <div class="empty-state" style="grid-column: 1/-1;">
                            <div>เกิดข้อผิดพลาด</div>
                            <div style="margin-top: 8px; font-size: 13px;">${error.message}</div>
                        </div>
                    `;
                }
            }

            // โหลดซีรีส์
            async function loadSeriesById(seriesId) {
                try {
                    document.getElementById('homeScreen').style.display = 'none';
                    document.getElementById('playerScreen').classList.add('active');

                    const response = await fetch(\`/api/series/\${seriesId}\`);
                    const data = await response.json();

                    if (data.success && data.data) {
                        currentSeriesData = data.data;
                        document.getElementById('playerTitle').textContent = data.data.title;
                        renderVideos();
                        renderEpisodeList();
                        loadHistory(); // รีโหลดประวัติ
                    } else {
                        alert(data.error || 'ไม่พบซีรีส์');
                        backToHome();
                    }
                } catch (error) {
                    alert('เกิดข้อผิดพลาด: ' + error.message);
                    backToHome();
                }
            }

            // กลับหน้าหลัก
            function backToHome() {
                pauseAllVideos();
                document.getElementById('playerScreen').classList.remove('active');
                document.getElementById('homeScreen').style.display = 'block';
                document.getElementById('videoContainer').innerHTML = '';
                currentSeriesData = null;
                currentEpisodeIndex = 0;
            }

            // แสดงวิดีโอ
            function renderVideos() {
                const container = document.getElementById('videoContainer');
                const episodes = currentSeriesData.episodes;

                episodes.forEach((episode, index) => {
                    const videoItem = document.createElement('div');
                    videoItem.className = 'video-item';
                    videoItem.innerHTML = \`
                        <div class="video-loading" id="loading-\${index}">
                            <div class="loading-spinner"></div>
                            <div class="loading-text">กำลังโหลดวิดีโอ...</div>
                        </div>

                        <video 
                            id="video-\${index}"
                            preload="metadata"
                            playsinline
                            webkit-playsinline
                            muted
                        >
                            <source src="\${episode.video_url}" type="video/mp4">
                        </video>

                        <div class="video-controls" id="controls-\${index}">
                            <div class="episode-info">
                                <div class="episode-number">ตอนที่ \${episode.episode_number}</div>
                                <div class="series-title">\${currentSeriesData.title}</div>
                                <div class="episode-count">\${episode.episode_number} / \${episodes.length}</div>
                            </div>
                            
                            <div class="control-bar">
                                <button class="control-btn" onclick="togglePlay(\${index})">
                                    <svg id="play-icon-\${index}" width="24" height="24" viewBox="0 0 24 24" fill="white">
                                        <polygon points="5 3 19 12 5 21 5 3"></polygon>
                                    </svg>
                                    <svg id="pause-icon-\${index}" width="24" height="24" viewBox="0 0 24 24" fill="white" style="display:none;">
                                        <rect x="6" y="4" width="4" height="16"></rect>
                                        <rect x="14" y="4" width="4" height="16"></rect>
                                    </svg>
                                </button>
                                
                                <div class="progress-container">
                                    <span class="time" id="current-time-\${index}">0:00</span>
                                    <div class="progress-bar" onclick="seekVideo(event, \${index})">
                                        <div class="progress-fill" id="progress-\${index}"></div>
                                    </div>
                                    <span class="time" id="duration-\${index}">0:00</span>
                                </div>

                                <button class="control-btn" onclick="toggleMute(\${index})">
                                    <svg id="volume-icon-\${index}" width="24" height="24" viewBox="0 0 24 24" fill="white">
                                        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                                        <path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                                    </svg>
                                    <svg id="mute-icon-\${index}" width="24" height="24" viewBox="0 0 24 24" fill="white" style="display:none;">
                                        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                                        <line x1="23" y1="9" x2="17" y2="15"></line>
                                        <line x1="17" y1="9" x2="23" y2="15"></line>
                                    </svg>
                                </button>
                            </div>
                        </div>

                        <div class="side-actions" id="side-actions-\${index}">
                            <div class="action-btn" onclick="openEpisodeModal()">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
                                    <rect x="3" y="3" width="7" height="7"></rect>
                                    <rect x="14" y="3" width="7" height="7"></rect>
                                    <rect x="14" y="14" width="7" height="7"></rect>
                                    <rect x="3" y="14" width="7" height="7"></rect>
                                </svg>
                                <span>ตอน</span>
                            </div>
                        </div>
                    \`;
                    container.appendChild(videoItem);

                    const video = document.getElementById(\`video-\${index}\`);
                    const loading = document.getElementById(\`loading-\${index}\`);
                    
                    video.addEventListener('loadstart', () => {
                        loading.classList.remove('hidden');
                    });

                    video.addEventListener('canplay', () => {
                        loading.classList.add('hidden');
                    });

                    video.addEventListener('waiting', () => {
                        loading.classList.remove('hidden');
                    });

                    video.addEventListener('playing', () => {
                        loading.classList.add('hidden');
                    });

                    video.addEventListener('timeupdate', () => updateProgress(index));
                    video.addEventListener('loadedmetadata', () => updateDuration(index));
                    video.addEventListener('ended', () => {
                        if (index < episodes.length - 1) {
                            jumpToEpisode(index + 1);
                        }
                    });

                    // เพิ่ม touch listener
                    addVideoTouchListener(videoItem, index);

                    // เมื่อวิดีโอพร้อมเล่น ถ้าเป็นตอนแรกให้เล่นอัตโนมัติ
                    if (index === 0) {
                        video.addEventListener('canplay', () => {
                            if (currentEpisodeIndex === 0) {
                                setTimeout(() => autoPlayCurrentVideo(), 500);
                            }
                        }, { once: true });
                    }
                });

                setupScrollHandler();
            }

            // Toggle UI
            function toggleUI(index) {
                const header = document.getElementById('playerHeader');
                const controls = document.getElementById(\`controls-\${index}\`);
                const sideActions = document.getElementById(\`side-actions-\${index}\`);

                const isHidden = header.classList.contains('hidden');

                if (isHidden) {
                    showUI();
                } else {
                    hideUI();
                }
            }

            // เพิ่ม event listener สำหรับ touch/click บนวิดีโอ
            function addVideoTouchListener(videoItem, index) {
                let touchStartTime = 0;
                let touchEndTime = 0;

                videoItem.addEventListener('touchstart', () => {
                    touchStartTime = Date.now();
                });

                videoItem.addEventListener('touchend', (e) => {
                    touchEndTime = Date.now();
                    const touchDuration = touchEndTime - touchStartTime;

                    // ถ้าแตะสั้นๆ (ไม่ใช่การ scroll) ให้ toggle UI
                    if (touchDuration < 200) {
                        e.preventDefault();
                        toggleUI(index);
                    }
                });

                // สำหรับ desktop
                videoItem.addEventListener('click', (e) => {
                    if (e.target.tagName !== 'BUTTON' && e.target.tagName !== 'INPUT') {
                        toggleUI(index);
                    }
                });
            }

            // แสดง UI
            function showUI() {
                document.getElementById('playerHeader').classList.remove('hidden');
                document.querySelectorAll('.video-controls').forEach(el => el.classList.remove('hidden'));
                document.querySelectorAll('.side-actions').forEach(el => el.classList.remove('hidden'));
                
                resetHideTimer();
            }

            // ซ่อน UI
            function hideUI() {
                document.getElementById('playerHeader').classList.add('hidden');
                document.querySelectorAll('.video-controls').forEach(el => el.classList.add('hidden'));
                document.querySelectorAll('.side-actions').forEach(el => el.classList.add('hidden'));
                
                clearTimeout(uiHideTimer);
            }

            // รีเซ็ตตัวจับเวลาซ่อน UI
            function resetHideTimer() {
                clearTimeout(uiHideTimer);
                uiHideTimer = setTimeout(() => {
                    hideUI();
                }, 3000);
            }

            function setupScrollHandler() {
                const container = document.getElementById('videoContainer');
                let isScrolling = false;

                container.addEventListener('scroll', () => {
                    const scrollTop = container.scrollTop;
                    const itemHeight = window.innerHeight;
                    const newIndex = Math.round(scrollTop / itemHeight);

                    if (newIndex !== currentEpisodeIndex && newIndex >= 0) {
                        pauseAllVideos();
                        currentEpisodeIndex = newIndex;
                        
                        // อัพเดทประวัติ
                        if (currentSeriesData) {
                            updateWatchHistory(currentEpisodeIndex + 1);
                        }
                        
                        // เล่นวิดีโอใหม่อัตโนมัติหลังจากหยุดเลื่อน
                        clearTimeout(isScrolling);
                        isScrolling = setTimeout(() => {
                            autoPlayCurrentVideo();
                        }, 200);
                    }
                });
            }

            // เล่นวิดีโอปัจจุบันอัตโนมัติ
            function autoPlayCurrentVideo() {
                const video = document.getElementById(`video-${currentEpisodeIndex}`);
                const playIcon = document.getElementById(`play-icon-${currentEpisodeIndex}`);
                const pauseIcon = document.getElementById(`pause-icon-${currentEpisodeIndex}`);
                
                if (video && video.paused) {
                    video.play().then(() => {
                        playIcon.style.display = 'none';
                        pauseIcon.style.display = 'block';
                        resetHideTimer();
                    }).catch(err => {
                        console.log('Auto-play prevented:', err);
                    });
                }
            }

            // อัพเดทประวัติการดู
            async function updateWatchHistory(episode) {
                if (!currentSeriesData) return;
                
                try {
                    await fetch('/api/update-episode', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            series_id: currentSeriesData.series_id,
                            episode: episode
                        })
                    });
                } catch (error) {
                    console.error('Error updating history:', error);
                }
            }

            function togglePlay(index) {
                const video = document.getElementById(\`video-\${index}\`);
                const playIcon = document.getElementById(\`play-icon-\${index}\`);
                const pauseIcon = document.getElementById(\`pause-icon-\${index}\`);

                if (video.paused) {
                    pauseAllVideos();
                    video.play();
                    playIcon.style.display = 'none';
                    pauseIcon.style.display = 'block';
                    resetHideTimer();
                } else {
                    video.pause();
                    playIcon.style.display = 'block';
                    pauseIcon.style.display = 'none';
                    showUI();
                }
            }

            function toggleMute(index) {
                const video = document.getElementById(\`video-\${index}\`);
                const volumeIcon = document.getElementById(\`volume-icon-\${index}\`);
                const muteIcon = document.getElementById(\`mute-icon-\${index}\`);

                video.muted = !video.muted;
                volumeIcon.style.display = video.muted ? 'none' : 'block';
                muteIcon.style.display = video.muted ? 'block' : 'none';
                resetHideTimer();
            }

            // เปิดเสียงทุกวิดีโอ
            function unmuteAllVideos() {
                document.querySelectorAll('video').forEach((v, i) => {
                    v.muted = false;
                    const volumeIcon = document.getElementById(\`volume-icon-\${i}\`);
                    const muteIcon = document.getElementById(\`mute-icon-\${i}\`);
                    if (volumeIcon && muteIcon) {
                        volumeIcon.style.display = 'block';
                        muteIcon.style.display = 'none';
                    }
                });
            }

            function pauseAllVideos() {
                document.querySelectorAll('video').forEach((v, i) => {
                    v.pause();
                    document.getElementById(\`play-icon-\${i}\`).style.display = 'block';
                    document.getElementById(\`pause-icon-\${i}\`).style.display = 'none';
                });
            }

            function updateProgress(index) {
                const video = document.getElementById(\`video-\${index}\`);
                const progress = document.getElementById(\`progress-\${index}\`);
                const currentTime = document.getElementById(\`current-time-\${index}\`);

                const percent = (video.currentTime / video.duration) * 100;
                progress.style.width = percent + '%';
                currentTime.textContent = formatTime(video.currentTime);
            }

            function updateDuration(index) {
                const video = document.getElementById(\`video-\${index}\`);
                const duration = document.getElementById(\`duration-\${index}\`);
                duration.textContent = formatTime(video.duration);
            }

            function seekVideo(event, index) {
                const video = document.getElementById(\`video-\${index}\`);
                const progressBar = event.currentTarget;
                const rect = progressBar.getBoundingClientRect();
                const percent = (event.clientX - rect.left) / rect.width;
                video.currentTime = percent * video.duration;
                resetHideTimer();
            }

            function formatTime(seconds) {
                const mins = Math.floor(seconds / 60);
                const secs = Math.floor(seconds % 60);
                return \`\${mins}:\${secs.toString().padStart(2, '0')}\`;
            }

            function renderEpisodeList() {
                const grid = document.getElementById('episodeGrid');
                grid.innerHTML = '';

                currentSeriesData.episodes.forEach((ep, index) => {
                    const item = document.createElement('div');
                    item.className = 'episode-item';
                    if (index === currentEpisodeIndex) {
                        item.classList.add('current');
                    }
                    item.textContent = ep.episode_number;
                    item.onclick = () => jumpToEpisode(index);
                    grid.appendChild(item);
                });
            }

            function jumpToEpisode(index) {
                const container = document.getElementById('videoContainer');
                pauseAllVideos();
                currentEpisodeIndex = index;
                
                container.scrollTo({
                    top: index * window.innerHeight,
                    behavior: 'smooth'
                });
                
                closeEpisodeModal();
                updateWatchHistory(index + 1);
                
                // เล่นวิดีโอใหม่อัตโนมัติหลังจาก scroll เสร็จ
                setTimeout(() => {
                    autoPlayCurrentVideo();
                }, 600);
            }

            function openEpisodeModal() {
                document.getElementById('episodeModal').classList.add('active');
                document.getElementById('backdrop').classList.add('active');
                renderEpisodeList();
                showUI();
            }

            function closeEpisodeModal() {
                document.getElementById('episodeModal').classList.remove('active');
                document.getElementById('backdrop').classList.remove('active');
            }

            document.getElementById('seriesInput').addEventListener('keypress', (e) => {
                if (e.key === 'Enter') searchSeries();
            });

            // เคลียร์การค้นหาเมื่อกด ESC
            document.getElementById('seriesInput').addEventListener('keydown', (e) => {
                if (e.key === 'Escape') {
                    loadAllSeries();
                }
            });

            // แสดง UI เมื่อเริ่มต้น
            setTimeout(() => {
                if (document.getElementById('playerScreen').classList.contains('active')) {
                    showUI();
                }
            }, 100);
        </script>
    </body>
    </html>
  `);
});

app.listen(port, () => {
  console.log('========================================');
  console.log('🚀 DramaHub Server Started!');
  console.log('========================================');
  console.log(`📡 URL: http://localhost:${port}`);
  console.log('🎬 Status: Ready!');
  console.log('========================================');
});
