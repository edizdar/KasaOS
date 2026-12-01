# KasaOS — Şifreli Sanal Masaüstü / Encrypted Virtual Desktop

<p align="center">
  <a href="#-türkçe">🇹🇷 Türkçe</a> •
  <a href="#-english">🇬🇧 English</a>
</p>

---

## 🇹🇷 Türkçe

**KasaOS**, bilgisayarınızda seçtiğiniz bir depolama klasörünü **Argon2id + AES-256-GCM** ile uçtan uca şifreleyen, ana parolanız olmadan klasördeki hiçbir dosyaya, dosya adına, klasör yapısına veya tarayıcı oturumuna erişilemeyen hafif ve taşınabilir bir **Windows Sanal Masaüstü** (Electron) uygulamasıdır.

> **KasaOS mu, KasaVM mi?**
> - **KasaOS** (bu depo): Sanal makine (VirtualBox) kurmadan doğrudan Windows üzerinde çalışan, dahili şifreli tarayıcı, dosya yöneticisi, parola kasası ve ofis/medya araçları sunan hafif şifreli masaüstü ortamıdır.
> - **KasaVM**: İçine gerçek masaüstü Windows 11 uygulamaları (Chrome, Word, Photoshop, bulut diskleri vb.) kurmak istiyorsanız VeraCrypt + VirtualBox tabanlı kardeş proje **[KasaVM](https://github.com/edizdar/KasaVM)**'e göz atın.

### Ne İşe Yarar & Temel Özellikler
- **Uçtan Uca Kriptografi:**
  - **Anahtar Türetme (KDF):** `Argon2id` (64 MiB bellek, 3 geçiş, 4 paralel iş parçacığı) + isteğe bağlı **2FA Anahtar Dosyası (`.kkey`)** + **256-bit Kurtarma Anahtarı**.
  - **Şifreleme:** İndeks (`vault.index.enc`), dosya içerikleri (`blobs/<uuid>.vblob`, 1 MiB parçalı AES-256-GCM + AAD) ve tarayıcı oturumları (`browser-session.enc`, `cookies-jar.enc`) ayrı **HKDF-SHA256** alt anahtarlarıyla korunur.
  - **Sıfır Açık Veri:** Depolama dizininde düz metin dosya adı veya içerik bırakılmaz.
- **Kalıcı Şifreli Oturum:** Dahili Güvenli Tarayıcı'daki oturumlarınız (Google, YouTube, WhatsApp Web, GitHub vb.) her kilitleme ve çıkışta şifrelenerek kasaya kaydedilir; geçici çalışma dizini bellekten ve diskten temizlenir.
- **Dahili Uygulamalar:** Dosya Yöneticisi (Windows uygulamalarıyla açıp otomatik geri şifreleme), **Gizlilik Araçları** (EXIF/GPS temizleyici, kimlik/belge filigranı, `.kasa` şifreli dosya paylaşım paketi, 3 geçişli dosya öğütücü), Güvenli Tarayıcı (👻 Hayalet Sekme + canlı reklam/izleyici sayacı + hızlı şifre kopyalama), Parola Kasası & 2FA (Chrome/Edge CSV içe aktarma + parola sağlık denetimi), Not & Kod Stüdyosu, Belgeler, Medya & Fotoğraf Görüntüleyici, Paint, Sistem Monitörü, Terminal ve Araçlar.
- **Tuzak Parola (Sahte Kasa — Plausible Deniability):** Aynı kasa klasöründe baskı altında masum bir sahte masaüstü açan bağımsız tuzak parola desteği.
- **Panik Kilit:** `Ctrl + Shift + L` ile oturumu şifreleyip anında kilitleme.

### Hızlı Kurulum (Önerilen)
1. **[Releases](https://github.com/edizdar/KasaOS/releases/latest)** sayfasından `KasaOS-Kurulum.exe` dosyasını indirin ve çalıştırın (tam çevrimdışı kurulum paketi — ek internet veya Node.js gerekmez).
2. Masaüstünde oluşan **KasaOS** kısayolu ile başlatın.
3. İlk açılışta şifreli kasa klasörünüzü seçin ve en az bir güçlü Ana Parola belirleyin.

### Kaynak Koddan Çalıştırma & Derleme
Gereksinimler: **Windows 10/11** ve **Node.js 18+**

```powershell
git clone https://github.com/edizdar/KasaOS.git
cd KasaOS
npm install
npm start
```

- **Testleri çalıştırma:** `npm test`
- **Penceresiz başlatma:** `KasaOS-Gizli-Baslat.vbs`
- **Kurulum paketi (`.exe`) derleme:** [Inno Setup 6](https://jrsoftware.org/isinfo.php) ile `installer\KasaOS-Setup.iss` dosyasını derleyin.

### Kısayollar
| Kısayol | İşlev |
| :--- | :--- |
| `Ctrl + Shift + L` | **Panik Kilit** (oturumu şifreleyip anında kilitler) |
| `Ctrl + Space` | **Genel Arama** (şifreli dosyalar, uygulamalar, şifreler, yer imleri) |
| `Alt + Sol / Sağ Ok` | Aktif pencereyi sola / sağa yasla |
| `Ctrl + S` | Not & Kod Stüdyosu'nda şifreli kaydet |

Ayrıntılı kullanım ve başka bilgisayara taşıma rehberi için [KULLANIM-REHBERI.html](KULLANIM-REHBERI.html) dosyasını tarayıcıda açabilirsiniz.

---

## 🇬🇧 English

**KasaOS** is a lightweight, portable **Encrypted Virtual Desktop** for Windows (built with Electron) that encrypts a user-chosen storage directory end-to-end with **Argon2id + AES-256-GCM**. Without the launcher and your master password, no file contents, filenames, folder structures, or browser sessions are accessible on disk.

> **KasaOS vs. KasaVM**
> - **KasaOS** (this repo): Lightweight encrypted desktop environment running directly on Windows without a hypervisor, featuring a built-in encrypted browser, file manager, password vault, editor, and media tools.
> - **KasaVM**: If you need full native Windows 11 desktop applications inside an isolated encrypted VM, check out the sibling **[KasaVM](https://github.com/edizdar/KasaVM)** project (VeraCrypt + VirtualBox).

### Key Features & Security Architecture
- **End-to-End Cryptography:**
  - **Key Derivation (KDF):** `Argon2id` (64 MiB memory, 3 passes, 4 lanes) + optional **2FA Keyfile (`.kkey`)** + **256-bit Recovery Key**.
  - **Authenticated Encryption:** Vault index (`vault.index.enc`), chunked file blobs (`blobs/<uuid>.vblob`, 1 MiB AES-256-GCM + AAD), and browser sessions (`browser-session.enc`, `cookies-jar.enc`) each use distinct **HKDF-SHA256** subkeys.
  - **Zero Plaintext on Disk:** No plaintext filenames or file contents are written to the vault folder.
- **Persistent Encrypted Browser Sessions:** Logged-in sessions in the built-in browser are encrypted back into the vault on lock/exit, and temporary runtime directories are wiped.
- **Built-in Apps:** Encrypted File Explorer (with live Windows app bridge & auto re-encryption), **Privacy Tools** (offline EXIF/GPS scrubber, ID/document watermarker, `.kasa` encrypted share packages, 3-pass crypto-shredder), Secure Browser (👻 ephemeral Ghost Tabs + live tracker counter + quick password fill), Password Vault & 2FA (Chrome/Edge CSV import + password health audit), Note & Code Studio, Docs, Media & Photo Viewer, Paint, System Monitor, Terminal, and Utilities.
- **Decoy Vault (Plausible Deniability):** Optional secondary decoy password opening a separate harmless desktop without revealing the real vault.
- **Panic Lock:** Press `Ctrl + Shift + L` to encrypt the active session and lock immediately.

### Quick Install (Recommended)
1. Download `KasaOS-Kurulum.exe` from the **[Releases](https://github.com/edizdar/KasaOS/releases/latest)** page and run it (offline all-in-one installer — no Node.js required).
2. Launch **KasaOS** from the Desktop or Start Menu shortcut.
3. Choose a vault directory and set a strong Master Password on first launch.

### Run from Source & Build
Requirements: **Windows 10/11** and **Node.js 18+**

```powershell
git clone https://github.com/edizdar/KasaOS.git
cd KasaOS
npm install
npm start
```

- **Run unit tests:** `npm test`
- **Build Windows installer:** Compile `installer\KasaOS-Setup.iss` with Inno Setup 6.

### Keyboard Shortcuts
| Shortcut | Action |
| :--- | :--- |
| `Ctrl + Shift + L` | **Panic Lock** (encrypt session and lock immediately) |
| `Ctrl + Space` | **Global Search** (encrypted files, apps, passwords, bookmarks) |
| `Alt + Left / Right` | Snap active window left / right |
| `Ctrl + S` | Save encrypted file in Studio |

## Hakkında / About
- **Geliştirici / Developer:** Erol Dizdar
- **Web:** [https://www.eroldizdar.tr](https://www.eroldizdar.tr)
- **GitHub:** [https://github.com/edizdar/KasaOS](https://github.com/edizdar/KasaOS)

## License
Distributed under the [MIT License](LICENSE).
