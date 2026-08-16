/* ==========================================================================
   SKYLINE — jarvis.js
   A lightweight, rule-based assistant. It reasons over the live weather/AQI
   state already loaded by app.js — no external AI key required.

   Want real free-text AI answers instead? Wire your own key into
   CONFIG.AI_API_KEY below and complete callExternalAI(). Never hardcode a
   real key here if this file will be shared or committed publicly.
   ========================================================================== */

const JARVIS_CONFIG = {
  AI_API_KEY: '', // optional — bring your own key, keep it out of shared code
};

const SUGGESTIONS = [
  "What's today's AQI?",
  'Is it safe to run outside?',
  'Should my kid play outside today?',
  'Do I need a mask today?',
  "What's the weather like?"
];

function initJarvis(){
  const window_ = document.getElementById('chatWindow');
  const suggestionsEl = document.getElementById('chatSuggestions');
  suggestionsEl.innerHTML = SUGGESTIONS.map(s => `<div class="suggestion-chip">${s}</div>`).join('');
  suggestionsEl.querySelectorAll('.suggestion-chip').forEach(chip => {
    chip.addEventListener('click', () => sendChat(chip.textContent));
  });

  addMessage('bot', `Hi, I'm Jarvis. Ask me about ${currentCity ? currentCity.name : 'your city'}'s air, weather, or whether it's a good day to be outside.`);

  document.getElementById('chatSend').addEventListener('click', () => {
    const input = document.getElementById('chatInput');
    if (input.value.trim()) sendChat(input.value.trim());
    input.value = '';
  });
  document.getElementById('chatInput').addEventListener('keydown', e => {
    if (e.key === 'Enter'){
      const input = document.getElementById('chatInput');
      if (input.value.trim()) sendChat(input.value.trim());
      input.value = '';
    }
  });
}

function addMessage(role, text){
  const win = document.getElementById('chatWindow');
  const div = document.createElement('div');
  div.className = `msg ${role}`;
  div.textContent = text;
  win.appendChild(div);
  win.scrollTop = win.scrollHeight;
}

async function sendChat(text){
  addMessage('user', text);
  const reply = JARVIS_CONFIG.AI_API_KEY
    ? await callExternalAI(text)
    : reasonLocally(text);
  addMessage('bot', reply);
}

/* ---------------------------- Local rule-based reasoning ---------------------------- */
function reasonLocally(raw){
  const q = raw.toLowerCase();
  const aqi = latestAir ? Math.round(latestAir.current.us_aqi) : null;
  const info = getAQIInfo(aqi);
  const w = latestWeather ? latestWeather.current : null;
  const city = currentCity ? currentCity.name : 'your city';

  if (aqi == null) return "I don't have live data loaded yet — give it a second and ask again.";

  if (/mask|n95|kn95/.test(q)){
    return aqi > 150
      ? `Yes — at AQI ${aqi} (${info.label}) in ${city}, an N95/KN95 mask meaningfully cuts your PM2.5 exposure outdoors.`
      : `Not really necessary right now — AQI in ${city} is ${aqi} (${info.label}), which is fine for most people without a mask.`;
  }
  if (/run|jog|exercise|workout|gym|walk|cycle|bike/.test(q)){
    if (aqi <= 100) return `Good to go — AQI is ${aqi} (${info.label}) in ${city}. Normal outdoor activity is fine.`;
    if (aqi <= 150) return `You can, but sensitive groups (kids, elderly, asthma/heart conditions) should shorten or move exertion indoors. AQI is ${aqi} (${info.label}).`;
    return `I'd move it indoors today — AQI is ${aqi} (${info.label}) in ${city}, which means noticeable health effects with outdoor exertion.`;
  }
  if (/kid|child|children|baby|toddler/.test(q)){
    return aqi <= 100
      ? `Should be fine — AQI is ${aqi} (${info.label}) in ${city}.`
      : `I'd shorten outdoor playtime today — AQI is ${aqi} (${info.label}), and kids are more sensitive to pollution than adults.`;
  }
  if (/aqi|air quality|pollution/.test(q)){
    return `${city} is at AQI ${aqi} right now — ${info.label}. ${info.advisory}`;
  }
  if (/weather|temperature|hot|cold|rain/.test(q) && w){
    return `${city}: ${Math.round(w.temperature_2m)}°C (feels like ${Math.round(w.apparent_temperature)}°C), humidity ${w.relative_humidity_2m}%, wind ${Math.round(w.wind_speed_10m)} km/h.`;
  }
  if (/hi|hello|hey/.test(q)){
    return `Hey! Ask me things like "is it safe to run outside" or "what's today's AQI" for ${city}.`;
  }
  return `I can answer questions about ${city}'s current AQI, weather, and whether it's a good time to be outside — try one of the suggestions below.`;
}

/* ---------------------------- Optional external AI hook ---------------------------- */
async function callExternalAI(userText){
  // Left intentionally unimplemented. If you want real free-text AI answers,
  // call your own backend proxy here (never call a provider directly from
  // client-side JS with a raw key — it will be visible to anyone viewing source).
  return reasonLocally(userText);
}

document.addEventListener('DOMContentLoaded', initJarvis);