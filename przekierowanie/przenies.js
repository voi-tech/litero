// Stary adres (literogame.vercel.app): przekazuje zapis gracza na nowy.
// Fragment adresu (#...) nie jest wysyłany do żadnego serwera. Zapis pod
// starym adresem zostaje nietknięty, więc w razie kłopotu nic nie ginie.
(() => {
  const target = 'https://litero.voitech.lol/';
  const read = key => {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  };
  const data = {
    profile: read('litero_profile_v1'),
    run: read('litero_run_v4'),
    highScore: read('litero_highscore'),
  };
  let url = target;
  if (Object.values(data).some(Boolean)) {
    let binary = '';
    for (const byte of new TextEncoder().encode(JSON.stringify(data))) binary += String.fromCharCode(byte);
    url += `#zapis=${btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}`;
  }
  document.getElementById('link').href = url;
  location.replace(url);
})();
