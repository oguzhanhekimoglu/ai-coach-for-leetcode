# AI Coach for LeetCode

[English](README.md)

> **Cevabı görmeden takıldığın yerden çık.** Soruyu, kodunu ve son Run/Submit sonucunu okuyup
> [Ollama](https://ollama.com) üzerindeki yerel modelle bir sonraki somut ipucunu veren Chrome yan paneli.

**Resmî değildir.** LeetCode ile bağlantısı yoktur ve LeetCode tarafından onaylanmamıştır. "LeetCode" adı ve
soru metinleri sahiplerine aittir.

<p>
  <img src="docs/hint.png" width="380" alt="Açık tema: süre sınırına takılan çözüm için iki ipucu">
  <img src="docs/build.png" width="380" alt="Koyu tema: birlikte yazalım modu, 6 adımdan 2.si">
</p>

Görüntülerdeki cevaplar `gemma4:12b` modelinin [test senaryolarındaki](scripts/dev/scenarios.ts) değiştirilmemiş çıktısıdır.

## Nasıl çalışır?

1. **Gizli analiz.** Model ilk istekte soruyu bir kez çözer ve planını saklar. Sonraki ipuçları bu plana dayanır.
2. **Teşhis.** Her cevapta nerede takıldığın belirlenir. Her durumun kendi ipucu sırası vardır:

   | Durum | Seviyeler |
   |---|---|
   | Yaklaşım bulma | Anlama → Yön → Yaklaşım → İskelet |
   | Hata ayıklama | Yer → Neden → Düzeltme fikri → Düzeltme |
   | Optimizasyon | Darboğaz → Yön → Teknik → Uygulama |

3. **Tek adım.** Cevapta somut bir gözlem, gerekirse kısa kod ve tek bir görev olur. Tam çözüm yalnızca sen
   onaylarsan gösterilir.

Üç kodlama seviyesi vardır. **Birlikte yazalım** modu çözümü küçük adımlara böler ve her adımda kodunu kontrol eder.
Sohbetler soru başına saklanır ve Markdown olarak dışa aktarılabilir.

## Kurulum

Node.js 22+, Chrome ve çalışan bir Ollama gerekir.

```console
git clone https://github.com/oguzhanhekimoglu/ai-coach-for-leetcode.git
cd ai-coach-for-leetcode
npm ci
npm run build
ollama pull gemma4:12b
```

1. `chrome://extensions` sayfasında **Geliştirici modu**nu aç.
2. **Paketlenmemiş öğe yükle** ile `dist/` klasörünü seç.
3. Bir LeetCode sorusu aç ya da açık sekmeyi yenile, sonra eklenti ikonuna tıkla.

## Kurallar ve gizlilik

- **Yarışmada kullanma.** LeetCode [yarışma kuralları](https://leetcode.com/discuss/post/951105/) dış yardımı
  yasaklar. Eklenti yarışma sayfalarında kapalıdır, ama başka yerden açtığın bir sorunun devam eden bir
  yarışmaya ait olduğunu anlayamaz.
- Senin yerine kod göndermez, çalıştırmaz ya da değiştirmez.
- Yalnızca açık olan soru sayfasını okur, LeetCode'a istek atmaz. Toplu veri çekmez.
- Soru, kod ve sonuçlar yalnızca kendi bilgisayarındaki Ollama'ya gider; ayarlar sadece `localhost` ve
  `127.0.0.1` adreslerini kabul eder. Geçmişi ayarlardan silebilirsin. Ollama'nın `cloud`
  modellerinden birini kendin seçersen veri Ollama sunucularına gönderilir.

## Sınırlar

- İpuçları küçük bir yerel modelden gelir ve yanlış olabilir. Zor sorularda kodunu yanlış yorumlayabilir ya da
  bir hatayı yanlış yaklaşım sanabilir.
- 12B model 8 GB VRAM'e tam sığmaz, cevaplar yavaş gelir. `num_ctx` değerini düşür ya da daha küçük model seç.
- LeetCode sayfası değişirse eklenti bozulabilir.

## Lisans

[MIT](LICENSE)
