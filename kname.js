// 업체명 정리와 저장 칸 번호. 수집 서버와 화면이 같은 규칙을 씁니다.
(function(g){
const norm=s=>String(s??"").normalize("NFKC").replace(/\((주|유|합|자|재|사)\)|주식회사|유한회사|유한책임회사|합자회사|합명회사/g,"").replace(/[^0-9A-Za-z가-힣一-龥]/g,"").toUpperCase();
const shard=n=>{let h=0;for(const c of [...n].slice(0,2))h=(h*31+c.codePointAt(0))%1024;return h};
g.KNAME={norm,shard};
})(globalThis);
