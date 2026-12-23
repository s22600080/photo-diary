// 서버 설정에 있는 문의 이메일과 용량을 문서에 넣는다
const v = await fetch('/api/service').then(r => r.json()).catch(() => ({}));
if (/^[^\s@]+@[^\s@]+$/.test(v.contact ?? '')) { const a = document.createElement('a'); a.href = 'mailto:' + v.contact; a.textContent = v.contact; document.getElementById('contact').replaceChildren(a); }
const gb = document.getElementById('gb'); if (gb && v.userGb) gb.textContent = v.userGb < 1 ? Math.round(v.userGb * 1000) + 'MB' : v.userGb + 'GB';
