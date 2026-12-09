# GoHealth Web

Admin och Clinician är två arbetsytor i samma Next.js-projekt.

## Kör lokalt

1. Öppna mappen `clinician` och kör `npm ci`.
2. Kopiera `.env.example` till `.env.local` och ange adress och publishable key för ditt Supabase-projekt.
3. Kör `npm run dev`. Clinician finns på `http://127.0.0.1:3040/` och Admin på `http://127.0.0.1:3040/admin`.

Kör `npm run typecheck`, `npm test` och `npm run build` från `clinician/`.

## Databasen

Databasen (migrationer, RLS, RPC:er, Edge Functions och tester) finns bara i [gohealth-backend](https://github.com/hannihalabi/gohealth-backend). Portalen anropar de funktioner som står i backendens `contracts/rpc.json`. Klona backend bredvid det här repot (`../gohealth-backend`), kör `npm ci` där och sedan `npm run test:database` i `clinician/`. Kommandot kör backendens databastester och kontrollerar att portalens anrop stämmer med kontraktet. En annan sökväg anges med `GOHEALTH_BACKEND_DIR`.

En ändring som rör både portalen och databasen görs på en gren med samma namn i båda repona. CI här kontrollerar portalen mot backendgrenen med samma namn, annars mot backendens `main`. Merga backend först.

## Publicering

Vercel-projektet `gohealth-clinician` bygger från `clinician/` i det här repot. Efter en push till `main` publicerar Vercel den färdiga versionen på `admin.hemlakare.se` och `clinician.hemlakare.se`. Kontrollera byggstatusen i Vercel efter en push.

`APP_ORIGIN` och `ADMIN_ORIGIN` konfigurerar portalernas domäner. Vercel-bygget kör portalens enhetstester och bygger. Databastesterna körs i CI (GitHub Actions) och i gohealth-backend.

## Skriv intyg

Fliken **Skriv intyg** i patientvyn skapar en signerad PDF och mejlar den till patienten. Innan den används i produktion:

1. Databasdelen (`20261201152621_certificates.sql` och `20261202064749_certificate_statement.sql` i gohealth-backend) är redan körd i driften.
2. Ange `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` och `SMTP_FROM` som miljövariabler i Vercel. Utan dem skickas inget och portalen säger det. Patientens svar går till den signerande personens inloggningsadress, om den ligger på samma domän som `SMTP_USER`; annars till avsändarkontot.

Mejlet går över TLS till SMTP-servern, men bilagan är inte krypterad för mottagaren. Signaturen är en ritad underskrift, inte en e-legitimation. Blanketterna är Hemläkare.se:s egna och ersätter inte myndigheternas officiella blanketter.

Blanketterna är PDF-filerna i `clinician/public/certificates/`. Portalen visar samma sidor att fylla i, och det färdiga intyget är sidorna med texten inskriven och formulärfälten borttagna. `sjukintyg.pdf` och `utlatande.pdf` är klinikens egna original; de fyra andra ritas av `node scripts/build-certificate-forms.mjs` (kör från `clinician/`). Byter du en fil måste fältnamnen stämma med `src/lib/certificates.ts`; testerna kontrollerar det.
