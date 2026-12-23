# پشتیبان بیرون از سرور

پرتال هر شب (از ساعت ۲) پایگاه داده و همهٔ فایل‌ها (`uploads` و `private`) را رمز می‌کند و در جایی بیرون از سرور می‌گذارد. ماهی یک بار هم آخرین نسخه را پس می‌گیرد، در یک پایگاه دادهٔ آزمایشی برمی‌گرداند و فایل‌هایش را تا آخر می‌خواند. اگر کپی یا آزمون ناموفق باشد، به مدیران پرتال اعلان می‌رسد. وضعیت در «تنظیمات پرتال ← سرور» دیده می‌شود.

## ۱. مقصد

یکی از این دو را انتخاب کنید.

**پوشهٔ شبکه** (یک پوشهٔ اشتراکی روی کامپیوتر یا سرور دیگر). برای پوشهٔ ویندوزی:

```bash
sudo apt install cifs-utils
sudo mkdir -p /mnt/portal-backup
sudo nano /etc/portal-backup.cred        # سه خط: username=…  password=…  domain=…
sudo chmod 600 /etc/portal-backup.cred
echo "//SERVER/SHARE /mnt/portal-backup cifs credentials=/etc/portal-backup.cred,uid=$(id -u),gid=$(id -g),file_mode=0600,dir_mode=0700,_netdev,nofail 0 0" | sudo tee -a /etc/fstab
sudo mount /mnt/portal-backup
```

اگر اتصال پوشه قطع باشد، پرتال روی دیسک خودش نمی‌نویسد و اعلان می‌دهد.

**فضای ابری یا سرور دیگر با rclone** (S3، SFTP و مانند آن): `sudo apt install rclone` و بعد با همان کاربری که پرتال را اجرا می‌کند `rclone config`. نامی که آنجا می‌سازید در مقصد می‌آید.

## ۲. تنظیم در `.env`

```bash
openssl rand -base64 32        # یک کلید تازه بسازید
nano /opt/roya-portal/.env
```

```
OFFSITE_BACKUP_TO=/mnt/portal-backup
# یا: OFFSITE_BACKUP_TO=rclone:arvan:portal-backup
OFFSITE_BACKUP_KEY=کلیدی که ساختید
```

`pm2 restart roya-portal` را بزنید و در «تنظیمات ← سرور و پشتیبان ← وضعیت سرور» دکمهٔ «همین حالا کپی کن» و بعد «آزمون بازیابی» را امتحان کنید.

**کلید را جای امنی بیرون از سرور هم نگه دارید.** اگر سرور از دست برود و کلید فقط روی آن بوده باشد، هیچ نسخه‌ای باز نمی‌شود. کلید را در گفتگو یا ایمیل نفرستید. بعد از عوض کردن کلید، نسخه‌های قبلی فقط با کلید قبلی باز می‌شوند.

| تنظیم | پیش‌فرض | معنا |
| --- | --- | --- |
| `OFFSITE_BACKUP_KEEP_DB` | ۳۰ | چند نسخه از پایگاه داده بماند |
| `OFFSITE_BACKUP_KEEP_FILES` | ۷ | چند نسخه از فایل‌ها بماند (هر نسخه همهٔ فایل‌هاست) |
| `OFFSITE_BACKUP_TEST_DAYS` | ۳۰ | فاصلهٔ آزمون بازیابی به روز |

آزمون بازیابی به یک پایگاه دادهٔ جدا به نام `<نام پایگاه پرتال>_restore_test` نیاز دارد و به پایگاه خود پرتال دست نمی‌زند. اگر کاربر پایگاه داده اجازهٔ ساختنش را نداشته باشد، یک بار اجرا کنید:

```bash
sudo -u postgres createdb -O portal portal_restore_test
```

## ۳. برگرداندن روی یک سرور تازه

فایل‌ها با GnuPG رمز شده‌اند و بدون پرتال هم باز می‌شوند. پرتال را طبق [INSTALL-PM2.md](INSTALL-PM2.md) نصب و متوقف کنید، دو فایل آخر را از مقصد بیاورید و:

```bash
gpg --decrypt portal-db-2026-12-23.sql.gz.gpg | gunzip | psql "postgresql://portal:STRONG_PASSWORD@localhost:5432/portal"
gpg --decrypt portal-files-2026-12-23.tar.gz.gpg | tar -xz -C /opt/roya-portal
```

`gpg` کلید را می‌پرسد. فایل `.env` در پشتیبان نیست؛ آن را از نو بسازید.
