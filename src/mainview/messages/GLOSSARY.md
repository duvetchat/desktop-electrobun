# How Duvet's languages write (#464)

`en.json` is the source. Each other file translates it key for key. `descriptions.json` says where a string shows and what fills it; a key tagged `[short]` sits in a fixed width (a button, a tab, a menu item). Keep it about as long as the English. The English follows `docs/redesign/COPY.md`, and the other languages keep its habits: sentence case, plain words, no "Failed to…", no exclamation marks.

The mobile app copies these files (`mobile/tool/sync-desktop-strings.sh`), so a word changed here changes there.

## Format

Every value is an ICU MessageFormat string (the format Flutter's ARB files, Android and translation tools read).

- `{name}` is filled in at run time: keep it, spelled the same, and move it wherever the sentence needs it.
- `{count, plural, one {# member} other {# members}}`: translate the words inside each case, keep `#`, and give the cases your language uses (`one`, `other`; `many` is optional). Russian and Ukrainian use `one`, `few`, `many` and `other`; Chinese, Japanese, Korean, Thai and Vietnamese `other` alone. Never drop `other`.
- `{place, select, room {…} call {…} other {…}}`: one sentence per case, so each can agree in gender and case.
- `<b>…</b>`, `<link>…</link>`, `<kbd>…</kbd>`: keep each tag around the words that mean the same thing in your sentence.
- An apostrophe before `{`, `}` or `#` escapes it. Write `’` (U+2019) in French and Italian elisions (`l’app`), which ICU never reads as one.

`lib/i18n.test.ts` checks each file: the same placeholders, tags and select cases as English, plural cases your language has, no forbidden word, and no formal you in Spanish (*usted*) or German (*Sie*).

## Tone

| Language | You | Notes |
|---|---|---|
| es | tú | Neutral Latin American: no *vosotros*, no Spain-only words (*ordenador* → *computadora*, or *equipo*). A storage bucket is *bucket*, as in es-ES. Unmute and undeafen are *Desactivar silencio*, *Desactivar ensordecimiento* (es-ES too); stopping anything else is *Dejar de…* (*Dejar de compartir*). Kick is *expulsar*, ban *banear* (*baneo*, *desbanear*), es-ES too. Quotes “…”. |
| fr | tu | Narrow no-break space (U+202F) before `? ! : ;` and inside « … ». |
| de | du | Lower-case *du* in UI text. Quotes „…“. |
| pt-BR | você | Brazilian spelling and words (*arquivo*, *tela*, *celular*). Quotes “…”. |
| it | tu | Quotes «…». |
| fi | sinä | Informal *sinä* (2nd person singular). Quotes ”…”. |
| en-GB | you | The English, spelt and worded the British way: *-ise* (*organise*, *recognise*), *colour*, *favourite*, *centre*, *licence* (noun), *cancelled*, *mobile* (not *cell*). Everything else as English, quotes “…”. |
| es-ES | tú | Spain's Spanish: *vosotros* for more than one person, Spain's words (*ordenador*, *móvil*). Quotes «…». |
| ru | вы | Lower-case *вы*, as Russian apps write it. Quotes «…». Write *ё* where it belongs. Kick is *выгнать*, ban *забанить* (*бан*, *разбанить*); *заблокировать* is only for blocking a person. |
| uk | ви | Lower-case *ви*. Quotes «…». Ukrainian words, never Russian ones; ’ (U+2019) for the apostrophe in words (*об’єкт*). |
| zh-CN | 你 | Simplified characters, mainland words (*文件*, *设置*, *视频*). Full-width punctuation (，。？：（）), quotes “…”, no space between Chinese and Latin letters or numbers. Kick is *踢出*, ban *封禁*, a moderator's mute (timeout) *禁言*. |
| zh-TW | 你 | Traditional characters, Taiwan's words (*檔案*, *設定*, *影片*, *訊息*), not Simplified turned Traditional. Full-width punctuation, quotes 「…」. A space between Chinese and Latin letters, numbers or a placeholder (*前往 Duvet*, *踢出 {name}*), none beside full-width punctuation. Kick is *踢出*, ban *停權*: *對 {name} 停權*. |
| ja | — | です/ます; leave out *あなた*, as Japanese does. Buttons and menu items as nouns or plain verbs (*保存*, *キャンセル*). Full-width punctuation (、。？), quotes 「…」. Kick is *キック*; ban is *BAN* in Latin letters inside Japanese (*BANしたユーザー*, *BANを解除*); deafen is *スピーカーミュート*. |
| ko | — | 해요체; leave out *당신*. Buttons and menu items as nouns (*저장*, *취소*). After a placeholder, both particles: *을(를)*, *이(가)*. A person's name takes *님* only in what's done to them as an admin (*{name}님 추방하기*, *{name}님 차단하기*, roles, removing from a group), nowhere else. Kick is *추방*, ban *차단*. Quotes “…”. |
| th | คุณ | Polite and neutral, without ครับ/ค่ะ. No full stop at a sentence's end: a space between sentences. Quotes “…”. |
| vi | bạn | Mute is *Tắt âm* (*Bỏ tắt âm*), deafen *Tắt tiếng* (*Bỏ tắt tiếng*). Quotes “…”. |

## Terms

| English | es | fr | de | pt-BR | it | fi |
|---|---|---|---|---|---|---|
| Space | Espacio | Espace | Space | Espaço | Spazio | Space |
| room | sala | salon | Raum | sala | stanza | huone |
| voice room | sala de voz | salon vocal | Sprachraum | sala de voz | stanza vocale | puhehuone |
| direct message | mensaje directo | message privé | Direktnachricht | mensagem direta | messaggio diretto | yksityisviesti |
| group | grupo | groupe | Gruppe | grupo | gruppo | ryhmä |
| Do not disturb | No molestar | Ne pas déranger | Nicht stören | Não perturbe | Non disturbare | Älä häiritse |

| English | ru | uk | zh-CN | zh-TW | ja | ko | th | vi |
|---|---|---|---|---|---|---|---|---|
| Space | Пространство | Простір | 空间 | 空間 | スペース | 스페이스 | สเปซ | Space |
| room | комната | кімната | 房间 | 房間 | ルーム | 방 | ห้อง | phòng |
| voice room | голосовая комната | голосова кімната | 语音房间 | 語音房間 | ボイスルーム | 음성 방 | ห้องเสียง | phòng thoại |
| direct message | личное сообщение | особисте повідомлення | 私信 | 私訊 | ダイレクトメッセージ | 다이렉트 메시지 | ข้อความส่วนตัว | tin nhắn riêng |
| group | группа | група | 群组 | 群組 | グループ | 그룹 | กลุ่ม | nhóm |
| Do not disturb | Не беспокоить | Не турбувати | 请勿打扰 | 請勿打擾 | 取り込み中 | 방해 금지 | ห้ามรบกวน | Không làm phiền |

en-GB keeps English's terms, and es-ES Spanish's.

Space is a name, so it keeps its capital as in English. A badge's name is translated, playfully and never as an insult (*Silly*: *Albern*, *Farfelu*, *おバカ*), and BOT is written in the language's script where it has its own (*БОТ*, *봇*, *ボット*, *机器人*). Duvet and Duvet Premium are never translated.

### End-to-end encryption

| English | es | fr | de | pt-BR | it | fi |
|---|---|---|---|---|---|---|
| end-to-end encryption | cifrado de extremo a extremo | chiffrement de bout en bout | Ende-zu-Ende-Verschlüsselung | criptografia de ponta a ponta | crittografia end-to-end | päästä päähän -salaus |
| device | dispositivo | appareil | Gerät | dispositivo | dispositivo | laite |
| recovery key | clave de recuperación | clé de récupération | Wiederherstellungsschlüssel | chave de recuperação | chiave di recupero | palautusavain |
| security keys | claves de seguridad | clés de sécurité | Sicherheitsschlüssel | chaves de segurança | chiavi di sicurezza | suojausavaimet |
| security number | número de seguridad | numéro de sécurité | Sicherheitsnummer | número de segurança | numero di sicurezza | turvanumero |
| fingerprint | huella | empreinte | Fingerabdruck | impressão digital | impronta | sormenjälki |

| English | ru | uk | zh-CN | zh-TW | ja | ko | th | vi |
|---|---|---|---|---|---|---|---|---|
| end-to-end encryption | сквозное шифрование | наскрізне шифрування | 端到端加密 | 端對端加密 | エンドツーエンド暗号化 | 종단간 암호화 | การเข้ารหัสจากต้นทางถึงปลายทาง | mã hóa đầu cuối |
| device | устройство | пристрій | 设备 | 裝置 | デバイス | 기기 | อุปกรณ์ | thiết bị |
| recovery key | ключ восстановления | ключ відновлення | 恢复密钥 | 復原金鑰 | リカバリーキー | 복구 키 | คีย์กู้คืน | khóa khôi phục |
| security keys | ключи безопасности | ключі безпеки | 安全密钥 | 安全金鑰 | セキュリティキー | 보안 키 | คีย์ความปลอดภัย | khóa bảo mật |
| security number | номер безопасности | номер безпеки | 安全码 | 安全碼 | セキュリティ番号 | 보안 번호 | หมายเลขความปลอดภัย | số bảo mật |
| fingerprint | отпечаток | відбиток | 指纹 | 指紋 | フィンガープリント | 지문 | ลายนิ้วมือ | dấu vân tay |

Three habits keep these strings safe to act on:

- *This device* is the one in hand, and a translation says it only where English does. A new device that asks to be approved, or one being removed, is *the new device* or *that device* (*새 기기*, *該裝置*, *そのデバイス*, *อุปกรณ์นั้น*).
- *Start over* (`e2e_start_over`) makes new keys and loses the history, so no other sentence takes its words: an approval that ended is begun again in others (*начните одобрение заново*, *hãy thực hiện lại*, *请重新发起*).
- Duvet's own box, outside its window, is the system's dialog (*cuadro de diálogo*, *диалог*, *віконце*, *提示框*, *對話方塊*, *ダイアログ*, *대화 상자*, *กล่องโต้ตอบ*, *hộp thoại*), never the word for the app's window.

## Forbidden words

Duvet says Space and room, never server and channel (#57). The same goes for each language:

| es | fr | de | pt-BR | it | fi |
|---|---|---|---|---|---|
| servidor, canal | serveur, canal | Server, Kanal | servidor, canal | server, canale | palvelin, kanava |

| en-GB | es-ES | ru | uk | zh-CN | zh-TW | ja | ko | th | vi |
|---|---|---|---|---|---|---|---|---|---|
| server, channel | servidor, canal | сервер, канал | сервер, канал | 服务器, 频道 | 伺服器, 頻道 | サーバー, チャンネル | 서버, 채널 | เซิร์ฟเวอร์, แชนแนล | máy chủ, kênh |

The only exceptions are the strings that mean the API itself (`ABOUT_THE_API` in `lib/wording.test.ts`).
