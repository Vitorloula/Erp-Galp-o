# T-058 — Widget Turnstile criado (15/12/2026)

- **Conta Cloudflare:** a mesma do projeto Pages `erp-galp-o`.
- **Nome:** `ERP Galpao - login`
- **Site key (pública):** `0x4AAAAAAGwHdVVLjPR_IfuR`
- **Modo:** managed · região world · bot fight mode desligado · offlabel falso
- **Hostnames:** `erp-galp-o.pages.dev`, `localhost`. O Turnstile cobre subdomínios do hostname cadastrado (confirmado na doc oficial), então os previews `*.erp-galp-o.pages.dev` estão cobertos.
- **Secret:** NÃO fica no repositório. Está só no painel da Cloudflare (Turnstile → widget → Settings → Secret key) e vai direto para o Supabase Auth em P8.
- **Onde a site key entra:** variável `VITE_TURNSTILE_SITE_KEY` do projeto Pages `erp-galp-o`, já gravada em produção e preview (15/12/2026). O CI continua sem a key, por design.
- **Ordem:** o código com o widget precisa estar publicado ANTES de ligar o CAPTCHA no Supabase (P8).
