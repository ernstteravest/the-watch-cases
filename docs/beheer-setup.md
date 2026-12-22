# Beheer (/beheer): eenmalige instellingen

Dit doet u zelf in Supabase (en eventueel Cloudflare). Er komen geen wachtwoorden
of sleutels in GitHub.

## 1. Database bijwerken

Voer de migraties uit zoals beschreven in `supabase/README.md`.

## 2. Supabase Auth instellen

Supabase-dashboard → **Authentication**:

| Waar | Instelling |
| --- | --- |
| **Sign In / Providers → User Signups** | **Allow new users to sign up: UIT.** Accounts ontstaan alleen via een uitnodiging. |
| **Sign In / Providers → Email** | Aan. *Confirm email*: aan. |
| **Multi-Factor → TOTP (App Authenticator)** | **Enabled**. |
| **Sign In / Providers → Email → Password requirements** | Minimaal 12 tekens; kleine letters, hoofdletters en cijfers. |
| **Attack Protection** | *Prevent use of leaked passwords* aanzetten als uw plan dat toestaat. |
| **URL Configuration → Site URL** | Het adres van de website, bijv. `https://thewatchcases.nl` (nu het Vercel-adres). |
| **URL Configuration → Redirect URLs** | Toevoegen: `https://<uw-adres>/beheer/auth/bevestigen` (en `http://localhost:3000/beheer/auth/bevestigen` voor lokaal testen). |

### E-mailsjablonen

**Authentication → Emails → Templates.** Vervang in deze twee sjablonen de link
zodat die via de website loopt (dan werkt de link in elke browser en verloopt hij
na eenmalig gebruik):

**Invite user**

```html
<h2>Uitnodiging voor beheer – The Watch Cases</h2>
<p>U bent uitgenodigd als beheerder. Klik op de link om een wachtwoord te kiezen en tweestapsverificatie in te stellen:</p>
<p><a href="{{ .SiteURL }}/beheer/auth/bevestigen?token_hash={{ .TokenHash }}&type=invite">Uitnodiging accepteren</a></p>
<p>Verwachtte u deze e-mail niet? Dan kunt u hem negeren.</p>
```

**Reset password**

```html
<h2>Nieuw wachtwoord – The Watch Cases beheer</h2>
<p>Klik op de link om een nieuw wachtwoord te kiezen:</p>
<p><a href="{{ .SiteURL }}/beheer/auth/bevestigen?token_hash={{ .TokenHash }}&type=recovery">Nieuw wachtwoord kiezen</a></p>
<p>Heeft u dit niet aangevraagd? Dan kunt u deze e-mail negeren; uw wachtwoord blijft ongewijzigd.</p>
```

Let op: de gratis e-mailserver van Supabase verstuurt maar enkele e-mails per uur.
Voor de livegang koppelen we Resend (gratis) onder **Authentication → Emails → SMTP Settings**.

## 3. De eerste eigenaar aanmaken

1. **Authentication → Users → Add user → Send invitation**, vul uw e-mailadres in.
2. Open **SQL Editor → New query**, pas het e-mailadres en de naam aan en klik **Run**:

```sql
insert into public.profiles (id, email, full_name, role_id)
select id, email, 'Uw naam', 'owner'
from auth.users
where email = 'uw@e-mailadres.nl';
```

3. Klik op de link in de uitnodigingsmail, kies een wachtwoord en stel de
   authenticator-app in. Daarna komt u in `/beheer`.

Volgende beheerders nodigt de eigenaar uit via **/beheer → Beheerders**. Daar kan de
eigenaar ook rollen wijzigen, accounts blokkeren en de tweestapsverificatie van een
andere beheerder resetten (bijv. bij een verloren telefoon).

### Eigen telefoon kwijt (eigenaar)

U kunt uw eigen tweestapsverificatie niet in `/beheer` resetten. Doe dit in Supabase:

1. **Authentication → Users**, klik op uw account.
2. Verwijder onder **Multi-Factor Authentication** de factor (*Delete factor*).
3. Log opnieuw in op `/beheer`; u stelt dan direct een nieuwe authenticator-app in.

Is er een tweede eigenaar, dan kan die de reset ook voor u doen via **Beheerders**.

## 4. (Aanbevolen) Cloudflare Turnstile

Gratis bescherming tegen automatische inlogpogingen.

1. https://dash.cloudflare.com → **Turnstile → Add widget**. Naam: *The Watch Cases beheer*;
   domeinen: uw Vercel-adres (en later `thewatchcases.nl`); modus: *Managed*.
2. Zet in Vercel → **Settings → Environment Variables**:
   `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (site key) en `TURNSTILE_SECRET_KEY` (secret key).
3. Opnieuw deployen.

Zonder Turnstile werkt inloggen ook; dan beschermen alleen de limieten op het aantal pogingen.

## 5. Bestellingen (stap 6)

Draai eerst `supabase/migrations/20261221100000_order_management.sql` (SQL Editor → New query → Run).

**Werkwijze in `/beheer` → Bestellingen**

1. *Betaald*: bevat de bestelling een logo, keur het eerst goed (of neem contact op met de klant).
2. *Productie starten*.
3. *Markeren als verzonden*: kies de vervoerder, vul de track & trace-code in en plak eventueel de
   volglink. Laat het vinkje aan om de klant automatisch te mailen.
4. *Markeren als afgeleverd*.

Elke stap kan één stap worden teruggezet. Een bestelling wordt nooit met de hand "Betaald": dat
doet alleen de bevestiging van Stripe.

**Wat pas werkt als de koppelingen aan staan**

- *Verzendmail aan de klant*: zodra `RESEND_API_KEY` en `EMAIL_FROM` zijn ingesteld. Tot die tijd
  meldt beheer dat er geen e-mail is verstuurd.
- *Terugbetalen en annuleren van betaalde bestellingen*: zodra Stripe is gekoppeld. Voeg in Stripe
  bij het webhook-endpoint `https://<uw-site>/api/webhooks/stripe` ook de gebeurtenis
  **`refund.updated`** toe, naast `checkout.session.completed` en
  `checkout.session.async_payment_succeeded`.
- Doe terugbetalingen altijd via `/beheer`, niet in het Stripe-dashboard: alleen dan staan ze
  bij de bestelling, in het logboek en later in de export voor de boekhouder.

Onbetaalde bestellingen kunnen altijd worden geannuleerd; er hoeft dan niets terug.

## 6. Bezoekersstatistieken (stap 8)

Draai `supabase/migrations/20261222100000_analytics_daily_salt.sql` (SQL Editor → New query → Run).

De website telt bezoeken zelf, zonder cookies en zonder externe diensten:

- Per paginabezoek: de pagina (zonder ?-gedeelte), het domein van de verwijzende site,
  campagnecodes (`utm_source`, `utm_medium`, `utm_campaign`), taal, soort apparaat en land.
- Een bezoekerscode die elke dag verandert: zo worden unieke bezoekers per dag geteld, maar
  kan niemand een bezoeker van dag tot dag volgen. Het geheim achter de code wordt na een
  dag gewist. IP-adressen worden niet opgeslagen.
- Ook: configurator geopend, in winkelmand gelegd, afrekenen gestart en bestelling betaald.
- Robots, zoekmachines en bezoekers met "Do Not Track" / "Global Privacy Control" worden
  niet geteld. Bezoeken aan `/beheer` ook niet.

Er is daardoor geen cookiebanner nodig. Vermeld de statistieken wel in de privacyverklaring.

Tip: zet in links in posts en advertenties campagnecodes, bijvoorbeeld
`https://the-watch-cases.vercel.app/?utm_source=instagram&utm_medium=social&utm_campaign=kerst`.

## 7. Dashboard (stap 9)

Draai `supabase/migrations/20261223100000_dashboard.sql` (SQL Editor → New query → Run).
Het dashboard staat op `/beheer` (Overzicht), met periodes van 7, 30 en 90 dagen en 12 maanden.

- **Verkoop** (rol met bestellingen): omzet, bestellingen, gemiddelde bestelling, terugbetalingen.
- **Bezoekers** (rol met statistieken): bezoekers per dag, van bezoek naar bestelling,
  pagina's, bronnen, apparaten, landen en campagnes.
- **Populaire ontwerpen**: modellen, kleurcombinaties, gravering en logo's.

Elke rol ziet alleen de cijfers waar hij recht op heeft; de database controleert dat zelf.

## 8. Teksten (stap 10)

Draai `supabase/migrations/20261224100000_content_sections.sql` (SQL Editor → New query → Run).
Op `/beheer/teksten` past u elke tekst van de website aan, in het Nederlands en het Engels.

- **Concept opslaan**: alleen zichtbaar in `/beheer`. **Publiceren**: direct op de website.
- **Origineel herstellen** zet de standaardtekst terug; **Geschiedenis** toont alle versies,
  en elke oude versie kan terug als concept.
- Teksten met `{price}`, `{count}` enz.: laat die woorden tussen accolades staan, daar vult de
  website zelf een waarde in. `/beheer` weigert een tekst waarin er een ontbreekt.
- Op de tekstpagina's (privacy, voorwaarden, over ons …) begint een lege regel een nieuwe alinea.
  Zodra privacy, cookies of voorwaarden een tekst hebben, verdwijnt de melding
  "Deze tekst wordt binnenkort toegevoegd".
- Is de database niet bereikbaar, dan toont de website gewoon de standaardteksten.
- Publiceren en herstellen komen in het logboek. Eigenaar en mede-oprichter mogen publiceren.

## 9. Foto's en film (stap 11)

Draai `supabase/migrations/20261225100000_media_video.sql` (SQL Editor → New query → Run).
Op `/beheer/foto-en-film` vervangt u de foto's en de film van de website: elke plek (de film
bovenaan de homepage, de brede foto's, de productfoto's …) heeft een eigen kaart.

- **Uploaden als concept** → controleren → **Publiceren**. **Origineel herstellen** zet de foto
  of film uit de websitecode terug; de **Geschiedenis** bewaart alle versies.
- Foto's: JPG, PNG, WebP of AVIF tot 10 MB, groot genoeg voor de plek. De server controleert
  het bestand zelf, zet het rechtop, verkleint het tot maximaal 3840 pixels breed en verwijdert
  verborgen gegevens zoals de GPS-locatie van een telefoonfoto.
- Films: MP4 (H.264) tot 50 MB, zonder geluid. Een geüploade film wordt rechtstreeks vanuit
  Supabase afgespeeld; het gratis abonnement heeft ongeveer 5 GB dataverkeer per maand.
  Houd films dus kort en klein (liefst onder 5 MB, telefoonversie onder 2 MB).
- Uploaden mag met het recht `media.manage`, publiceren met `content.publish`
  (eigenaar en mede-oprichter hebben beide).
- Supabase heeft per project ook een eigen maximale bestandsgrootte (**Storage → Settings →
  Upload file size limit**, gratis abonnement maximaal 50 MB). Staat die lager, dan geldt die.

## 10. Klanten, facturen en export (stap 12)

Voer eerst `supabase/migrations/20261226100000_customers_invoices.sql` uit in de SQL Editor.

**Facturen aanzetten.** Ga naar **Instellingen** (alleen de eigenaar kan wijzigen) en vul in:

1. **Bedrijfsgegevens**: officiële naam, adres, KvK-nummer (8 cijfers) en, als u btw rekent, uw btw-id.
2. **Btw en facturen**: kies of u btw rekent (standaard) of de kleineondernemersregeling (KOR) gebruikt, en het
   tarief per land. Laat de tarieven controleren door uw boekhouder. Boven € 10.000 per jaar aan verkopen naar
   consumenten in andere EU-landen geldt het tarief van dat land (OSS-regeling).

Daarna krijgt elke betaalde bestelling automatisch een factuur, met een doorlopend nummer per jaar (2027-0001,
2027-0002, …). Bestellingen die al betaald waren, krijgen op de bestelpagina een knop **Factuur maken**. Een factuur
kan niet meer worden gewijzigd of verwijderd: corrigeren gaat met een **creditnota** (rechten: terugbetalen). De
bedrijfsgegevens worden bij het maken op de factuur vastgelegd; later wijzigen verandert oude facturen niet.

**Klanten** (Klanten in het menu): bestellingen, privacyverzoeken en contactgegevens per klant.

- **Privacyverzoek registreren**: noteer elk AVG-verzoek. U ziet de uiterste antwoorddatum (één maand).
- **Gegevens downloaden**: alles wat over de klant bewaard wordt, in één bestand. Voor inzage en overdracht.
- **Persoonsgegevens verwijderen** (alleen de eigenaar): wist naam, e-mail, telefoon, adressen, graveringen,
  logo's en de nieuwsbrief. Kan pas als er geen bestelling meer loopt. Facturen blijven 7 jaar bewaard
  (fiscale bewaarplicht); dat mag onder de AVG.

**Export** (Export in het menu): CSV-bestanden per maand, kwartaal, jaar of eigen periode, voor facturen en
creditnota's (met btw), betalingen, bestellingen en klanten. Elke download staat in het logboek.

## 11. Kortingscodes (stap 13)

Voer eerst `supabase/migrations/20261227100000_discount_codes.sql` uit in de SQL Editor.

Ga naar **Kortingscodes** (eigenaar en mede-oprichter). Een code geeft een percentage of vast bedrag korting op de producten,
of gratis verzending. Optioneel: begin- en einddatum, maximaal aantal keer, één keer per klant (herkend aan het
e-mailadres) en een minimaal bestelbedrag. Klanten vullen de code in bij het afrekenen; één code per bestelling.

- Een code telt als gebruikt zodra de bestelling betaald is. Een onbetaalde bestelling houdt haar plek 1 uur vast.
- De database controleert elke bestelling met een code opnieuw, ook het bedrag. Een code kan dus niet vaker worden
  gebruikt dan ingesteld, ook niet als twee klanten tegelijk afrekenen.
- **Pauzeren** zet een code direct uit. Code, soort en hoogte liggen vast; wilt u die anders, maak dan een nieuwe code.
- De korting staat op de betaalpagina (Stripe), in de bevestigingsmail, op de factuur en in de export van bestellingen.
- Een bestelling kan niet onder € 0,50 uitkomen (het minimum van Stripe); zo'n code wordt bij het afrekenen geweigerd.

## 12. Rollen: eigenaar en mede-oprichter

Voer `supabase/migrations/20261228100000_cofounder_role.sql` uit in de SQL Editor. Er zijn daarna twee rollen:

| | Eigenaar | Mede-oprichter |
|---|---|---|
| Bestellingen, terugbetalingen, facturen en creditnota's | ✓ | ✓ |
| Klanten, privacyverzoeken, gegevens downloaden, export | ✓ | ✓ |
| Prijzen, verzendkosten, kortingscodes | ✓ | ✓ |
| Teksten, foto's en film, statistieken, dashboard | ✓ | ✓ |
| Instellingen bekijken | ✓ | ✓ |
| Beheerders uitnodigen, blokkeren of hun rol wijzigen | ✓ | – |
| Bedrijfs- en btw-instellingen wijzigen | ✓ | – |
| Klantgegevens definitief verwijderen (AVG) | ✓ | – |
| Logboek bekijken | ✓ | – |

Iedereen die eerder manager, redacteur of klantenservice was, is automatisch mede-oprichter geworden.
Er blijft altijd minstens één actieve eigenaar; de database staat niet toe dat de laatste eigenaar wordt
gedegradeerd of geblokkeerd.

## 13. Kleuren in de configurator (stap 14)

Voer `supabase/migrations/20261229100000_configurator_colors.sql` uit in de SQL Editor. Hij begint met de kleuren
die de website nu heeft, dus voor klanten verandert er niets tot u iets wijzigt.

Ga naar **Kleuren** (eigenaar en mede-oprichter):

- **Per kleur**: Nederlandse en Engelse naam, aanbieden voor de buitenkant en/of de binnenkant, en **Beschikbaar**
  (uitzetten als het leer op is). Kleuren worden nooit verwijderd; oude bestellingen houden hun kleur.
- **Nieuwe kleur**: naam, kleur van het leer en de stiksels (met kleurkiezer en voorbeeld), en optioneel een iets
  andere tint voor suède en glad nappaleer.
- **Standaard voor buitenkant/binnenkant**: de kleur die klanten als eerste zien.
- De database bewaakt dat er altijd minstens één kleur voor beide kanten is, en dat de standaardkleur aan staat.
- Wijzigingen staan direct online in de configurator (ook in 3D), de winkelmand en het afrekenen. Een ontwerp in een
  kleur die uit staat, wordt in de winkelmand gemarkeerd en kan niet worden besteld; een gedeelde link opent dan met
  de standaardkleur.
- De productfoto's op de rest van de website veranderen niet mee: dat zijn echte foto's (zie **Foto's en film**).
- Kan de database even niet worden bereikt, dan gebruikt de configurator de ingebouwde kleuren.

## 14. Meldingen (stap 15)

Voer `supabase/migrations/20261230100000_notifications.sql` uit in de SQL Editor.

**Wat u krijgt**, op thewatchcases@gmail.com (te wijzigen op **Meldingen**):

- **Direct** bij een probleem: een betaling die niet kon worden verwerkt (of zonder bestelling), een orderbevestiging
  die niet kon worden verstuurd, een terugbetaling die Stripe weigerde, niet kon worden opgeslagen of later mislukte, en
  een fout bij het afrekenen. Hetzelfde probleem wordt hoogstens één keer per uur gemaild; herhalingen worden geteld.
- **Elke ochtend** (alleen als er iets is): bestellingen die na 14 werkdagen nog niet zijn verzonden, en logo's die al
  2 dagen of langer op goedkeuring wachten.
- **Maandagochtend**: een weekoverzicht van de vorige week (bestellingen, omzet, terugbetalingen, kortingscodes,
  bezoekers, meest gekozen modellen en kleuren, openstaande bestellingen en problemen).
- De e-mails bevatten bestelnummers en links naar /beheer, geen namen, adressen of e-mailadressen van klanten.

**Op de pagina Meldingen** ziet u of alles werkt, alle verstuurde meldingen (ook als e-mail nog niet is ingesteld), en
kunt u als eigenaar het adres wijzigen, meldingen uitzetten, een testmelding sturen en het weekoverzicht direct sturen.
Mede-oprichters kunnen de pagina bekijken.

**Instellen in Vercel** (Settings → Environment Variables):

1. `CRON_SECRET`: een lange willekeurige waarde (bijv. de uitkomst van `openssl rand -hex 32`). Vercel stuurt die mee
   met de dagelijkse taak uit `vercel.json`; zonder deze waarde draaien de ochtendcontrole en het weekoverzicht niet.
   Zet hem nooit in de code of in een chat.
2. Daarna opnieuw deployen. Onder **Settings → Cron Jobs** ziet u de taak `/api/cron/meldingen`.
3. Mailen gebeurt pas als Resend is ingesteld (`RESEND_API_KEY` en `EMAIL_FROM`, zie hierboven). Stuur daarna een
   testmelding vanaf **Meldingen**.

Op het gratis Hobby-abonnement draait de taak één keer per dag; het precieze tijdstip kan binnen het uur verschuiven
(tussen ongeveer 7 en 9 uur Nederlandse tijd).

## Checklist voor de livegang

Alles op één plek, in een handige volgorde. De details staan in de hoofdstukken hierboven. Zet nooit sleutels of
wachtwoorden in de code, in GitHub of in een chat: alleen in Vercel en Supabase zelf.

**1. Supabase**

- [ ] Alle migraties uit `supabase/migrations/` zijn uitgevoerd, in volgorde (de tabel in `supabase/README.md` laat
  per migratie zien waaraan u dat herkent).
- [ ] Auth → URL Configuration: Site URL en Redirect URL wijzen naar het echte domein (hoofdstuk 2).
- [ ] Er is een eigenaar met tweestapsverificatie, en mede-oprichters zijn uitgenodigd via **Beheerders**.
- [ ] Kijk welke back-ups uw Supabase-abonnement bevat, en maak daarnaast regelmatig exports via **Export**.

**2. Vercel → Settings → Environment Variables** (alleen de namen staan in `.env.example`)

- [ ] Nodig: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`.
- [ ] Aanbevolen: `ADMIN_HASH_SECRET`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` en `TURNSTILE_SECRET_KEY` (hoofdstuk 4).
- [ ] Bij de livegang: `NEXT_PUBLIC_SITE_URL` (het echte domein) en `NEXT_PUBLIC_ALLOW_INDEXING=true`, zodat Google de
  website mag tonen. Daarna opnieuw deployen.

**3. In /beheer**

- [ ] **Instellingen**: bedrijfsgegevens en btw (overleg de btw met uw boekhouder); zonder deze gegevens geen facturen.
- [ ] **Prijzen**: prijzen, verzendkosten en welke modellen te koop zijn.
- [ ] **Teksten**: privacyverklaring, algemene voorwaarden, contact en veelgestelde vragen nagelezen en gepubliceerd.
- [ ] **Kleuren** en **Foto's en film**: zoals u ze wilt.
- [ ] **Meldingen**: het juiste e-mailadres.

**4. E-mail (Resend)**

- [ ] Een eigen domein geverifieerd in Resend, daarna `RESEND_API_KEY` en `EMAIL_FROM` in Vercel.
- [ ] Testmelding sturen vanaf **Meldingen**, en een testbestelling plaatsen om de orderbevestiging te zien.

**5. Betalingen (Stripe)**: eerst in testmodus

- [ ] `STRIPE_SECRET_KEY` met een **test**sleutel (`sk_test_…`).
- [ ] In Stripe een webhook naar `https://<uw-domein>/api/webhooks/stripe` met de gebeurtenissen
  `checkout.session.completed`, `checkout.session.async_payment_succeeded` en `refund.updated`; zet het
  ondertekeningsgeheim in `STRIPE_WEBHOOK_SECRET`.
- [ ] Een testbestelling helemaal doorlopen: betalen, kortingscode, logo goedkeuren, verzenden, terugbetalen, factuur.
- [ ] Pas daarna live: een live sleutel (`sk_live_…`), een nieuwe webhook in live-modus met een eigen
  `STRIPE_WEBHOOK_SECRET`, en bewust `STRIPE_ALLOW_LIVE=true`. Zonder die laatste weigert de website een live sleutel.

**6. Nog te beslissen** (in de code nog leeg)

- [ ] Links naar Instagram en LinkedIn (`src/config/site.ts`).

## Hoe de beveiliging werkt

- Inloggen met e-mail en wachtwoord, daarna **altijd** een code uit de authenticator-app.
- Max. 5 inlogpogingen per account en 20 per netwerkadres per kwartier; 5 codepogingen per 5 minuten.
- Automatisch uitloggen na 30 minuten zonder activiteit en uiterlijk 12 uur na inloggen.
- De inlogcookies zijn alleen geldig voor `/beheer` en niet leesbaar voor scripts.
- Elke pagina controleert opnieuw of u (nog) beheerder bent; de database controleert het nog een keer.
- Inloggen, mislukte pogingen, uitloggen en wachtwoordwijzigingen komen in het logboek
  (`audit_logs`), met een onherleidbare code in plaats van uw IP-adres.
- Een gestolen wachtwoord-resetmail is niet genoeg: wie al tweestapsverificatie heeft,
  moet eerst de code invullen voordat een nieuw wachtwoord kan worden gekozen.
