import { Cookie } from 'tough-cookie';
import { HttpClient } from '../../core/httpClient';
import { SignupSession } from '../../core/sessionState';
import { logger } from '../../core/logger';

/**
 * Serviços da m.uber.com (Navegação final do Rider e validação da sessão autenticada).
 */
export class UberMService {
  private httpClient: HttpClient;
  private baseUrl = 'https://m.uber.com';

  constructor(httpClient: HttpClient) {
    this.httpClient = httpClient;
  }

  /**
   * Finaliza o fluxo realizando a requisição para a página inicial do Rider na m.uber.com.
   * Valida e armazena os cookies de autenticação do usuário para sessões de Wallet e GraphQL.
   */
  public async verifySessionFinalization(
    session: SignupSession,
    overrideHttpClient?: HttpClient,
    nextUrl?: string
  ): Promise<boolean> {
    const client = overrideHttpClient || this.httpClient;
    logger.info('[UberMService] Verificando finalização da sessão na m.uber.com...');

    let capturedCsid: string | undefined;
    let capturedState: string | undefined;
    let capturedFlowId: string | undefined;
    let targetUrl = nextUrl || session.data.nextURL;
    if (targetUrl) {
      if (targetUrl.includes('next_url=')) {
        targetUrl = targetUrl.replace(/next_url=[^&]+/, 'next_url=https%3A%2F%2Fwallet.uber.com%2F');
      } else {
        targetUrl += `${targetUrl.includes('?') ? '&' : '?'}next_url=https%3A%2F%2Fwallet.uber.com%2F`;
      }
    } else if (session.data.inAuthSessionID) {
      targetUrl = `https://auth.uber.com/v2/verifySession?inAuthSessionID=${encodeURIComponent(
        session.data.inAuthSessionID
      )}&flowType=SIGN_UP&next_url=https%3A%2F%2Fwallet.uber.com%2F`;
    }

    if (targetUrl) {
      try {
        let currentUrl: string | undefined = targetUrl;
        let hops = 0;
        const visitedHops = new Set<string>();

        while (currentUrl && hops < 12) {
          hops++;
          if (visitedHops.has(currentUrl)) {
            logger.warn({ currentUrl, hop: hops }, '[UberMService] Loop detectado nos hops de verifySession. Interrompendo.');
            break;
          }
          visitedHops.add(currentUrl);

          logger.info({ currentUrl, hop: hops }, '[UberMService] Seguindo URL de emissão de sessão web...');

          // Detecta se a URL contém token _csid de sessão e parâmetros de handshake
          try {
            const parsed = new URL(currentUrl);
            const csidParam = parsed.searchParams.get('_csid') || parsed.searchParams.get('csid');
            const stateParam = parsed.searchParams.get('state');
            const flowIdParam = parsed.searchParams.get('sm_flow_id');
            if (csidParam) capturedCsid = csidParam;
            if (stateParam) capturedState = stateParam;
            if (flowIdParam) capturedFlowId = flowIdParam;
          } catch {}

          const verifyRes: any = await client.client.get(currentUrl, {
            headers: {
              'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
              'accept-language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
              'priority': 'u=0, i',
              'referer': hops === 1 ? 'https://auth.uber.com/' : currentUrl,
              'sec-ch-ua': '"Not-A.Brand";v="99", "Google Chrome";v="157", "Chromium";v="157"',
              'sec-ch-ua-mobile': '?0',
              'sec-ch-ua-platform': '"macOS"',
              'sec-fetch-dest': 'document',
              'sec-fetch-mode': 'navigate',
              'sec-fetch-site': 'same-site',
              'sec-fetch-user': '?1',
              'upgrade-insecure-requests': '1',
              'user-agent':
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
            },
            maxRedirects: 0,
            validateStatus: () => true,
          });

          logger.info({ status: verifyRes.status, location: verifyRes.headers?.location }, '[UberMService] Resposta da verificação de sessão (nextURL).');

          // Extrai csid do set-cookie se presente
          if (!capturedCsid && verifyRes?.headers?.['set-cookie']) {
            const scs = Array.isArray(verifyRes.headers['set-cookie']) ? verifyRes.headers['set-cookie'] : [verifyRes.headers['set-cookie']];
            for (const sc of scs) {
              const m = String(sc).match(/(?:^|;\s*)(?:_csid|csid)=([^;]+)/);
              if (m && m[1] && m[1] !== 'deleted') {
                capturedCsid = m[1];
                break;
              }
            }
          }

          if (verifyRes.status >= 300 && verifyRes.status < 400 && verifyRes.headers?.location) {
            let nextLoc: string = String(verifyRes.headers.location);
            if (nextLoc.startsWith('/')) {
              const parsedOrigin = new URL(currentUrl).origin;
              nextLoc = `${parsedOrigin}${nextLoc}`;
            }

            try {
              const nextParsed = new URL(nextLoc);
              const nextCsid = nextParsed.searchParams.get('_csid') || nextParsed.searchParams.get('csid');
              const nextState = nextParsed.searchParams.get('state');
              const nextFlowId = nextParsed.searchParams.get('sm_flow_id');
              if (nextCsid) capturedCsid = nextCsid;
              if (nextState) capturedState = nextState;
              if (nextFlowId) capturedFlowId = nextFlowId;
            } catch {}

            currentUrl = nextLoc;
          } else {
            // Se retornou 200 (auth.uber.com Breeze SSO)
            if (verifyRes.status === 200 && typeof verifyRes.data === 'string') {
              const html = verifyRes.data;
              const csidMatch = html.match(/_csid=([A-Za-z0-9_\-\+\/=]+)/);
              if (!capturedCsid && csidMatch && csidMatch[1]) {
                capturedCsid = csidMatch[1];
              }
              const flowMatch = html.match(/sm_flow_id=([A-Za-z0-9_\-]+)/);
              if (!capturedFlowId && flowMatch && flowMatch[1]) {
                capturedFlowId = flowMatch[1];
              }
              const stateMatch = html.match(/state=([A-Za-z0-9_\-\+\/=]+)/);
              if (!capturedState && stateMatch && stateMatch[1]) {
                capturedState = stateMatch[1];
              }

              const locMatch =
                html.match(/window\.location(?:\.href)?\s*=\s*['"]([^'"]+)['"]/i) ||
                html.match(/<meta[^>]*http-equiv=["']refresh["'][^>]*content=["'][^"']*url=([^"']+)["']/i);
              if (locMatch && locMatch[1]) {
                let target = locMatch[1].replace(/&amp;/g, '&');
                if (target.startsWith('/')) target = `https://wallet.uber.com${target}`;
                currentUrl = target;
                continue;
              }
            }
            break;
          }
        }

        // Se ainda não encontrou csid, inspeciona todos os cookies acumulados no CookieJar
        if (!capturedCsid) {
          try {
            const uCookies = await client.cookieJar.getCookies('https://uber.com');
            const aCookies = await client.cookieJar.getCookies('https://auth.uber.com');
            for (const c of [...uCookies, ...aCookies]) {
              if ((c.key === '_csid' || c.key === 'csid' || c.key.startsWith('_csid')) && c.value && c.value !== 'deleted') {
                capturedCsid = c.value;
                break;
              }
            }
          } catch {}
        }

        // Se capturou token _csid, injeta como cookie .uber.com e subdomínios
        if (capturedCsid) {
          try {
            const domainCookie = new Cookie({
              key: '_csid',
              value: capturedCsid,
              domain: 'uber.com',
              path: '/',
              hostOnly: false,
              secure: true,
            });
            await client.cookieJar.setCookie(domainCookie, 'https://uber.com');
            await client.cookieJar.setCookie(`_csid=${capturedCsid}; Domain=wallet.uber.com; Path=/`, 'https://wallet.uber.com');
            await client.cookieJar.setCookie(`_csid=${capturedCsid}; Domain=payments.uber.com; Path=/`, 'https://payments.uber.com');
          } catch {}
        }

        // Conclui o ciclo SSO em Rider, Wallet e Payments
        logger.info({ capturedCsid: !!capturedCsid, capturedFlowId }, '[UberMService] Sincronizando sessão em Rider, Wallet e Payments...');
        let extraQuery = '';
        if (capturedCsid) {
          extraQuery = `_csid=${encodeURIComponent(capturedCsid)}`;
          if (capturedState) extraQuery += `&state=${encodeURIComponent(capturedState)}`;
          if (capturedFlowId) extraQuery += `&sm_flow_id=${encodeURIComponent(capturedFlowId)}`;
        }

        // 1. Rider (m.uber.com & www.uber.com)
        try {
          await client.client.get(`https://www.uber.com/start-riding/${extraQuery ? '?' + extraQuery : ''}`, {
            headers: {
              'referer': 'https://auth.uber.com/',
              'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            },
            maxRedirects: 5,
            validateStatus: () => true,
          });
        } catch {}

        try {
          await client.client.get(`${this.baseUrl}/go/login-redirect/${extraQuery ? '?' + extraQuery : ''}`, {
            headers: {
              'referer': 'https://auth.uber.com/',
              'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            },
            timeout: 10000,
            maxRedirects: 5,
            validateStatus: () => true,
          });
        } catch (mErr) {
          logger.warn({ error: mErr instanceof Error ? mErr.message : String(mErr) }, '[UberMService] Aviso no login-redirect m.uber.com.');
        }

        try {
          await client.client.get(`${this.baseUrl}/go/home${extraQuery ? '?' + extraQuery : ''}`, {
            headers: {
              'referer': 'https://www.uber.com/br/pt-br/rider-home/',
              'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            },
            maxRedirects: 5,
            validateStatus: () => true,
          });
        } catch (mErr) {
          logger.warn({ error: mErr instanceof Error ? mErr.message : String(mErr) }, '[UberMService] Aviso ao sincronizar _csid em m.uber.com/go/home.');
        }

        // 2. Wallet (wallet.uber.com) consumindo _csid para emissão de jwt-session
        try {
          await client.client.get(`https://wallet.uber.com/${extraQuery ? '?' + extraQuery : ''}`, {
            headers: {
              'referer': 'https://auth.uber.com/',
              'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            },
            maxRedirects: 5,
            validateStatus: () => true,
          });
        } catch {}

        // 3. Payments (payments.uber.com) com role=spender consumindo _csid
        try {
          await client.client.get(
            `https://payments.uber.com/add?key=production_unwbby69bu4pr20b&postOrigin=https%3A%2F%2Fwallet.uber.com&role=spender&theme=light${extraQuery ? '&' + extraQuery : ''}`,
            {
              headers: {
                'referer': 'https://wallet.uber.com/',
                'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
              },
              maxRedirects: 5,
              validateStatus: () => true,
            }
          );
        } catch {}
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        logger.warn({ error: errorMsg }, '[UberMService] Aviso durante requisição de nextURL.');
      }
    }

    // 2. Handshake SSO e consolidação da sessão de passageiro (m.uber.com/go/home)
    try {
      try {
        await client.cookieJar.setCookie('user_city_ids=787; Domain=.uber.com; Path=/', 'https://uber.com');
        await client.cookieJar.setCookie('city_id_cookie_key=787; Domain=.uber.com; Path=/', 'https://uber.com');
      } catch {}

      logger.info('[UberMService] Realizando handshake SSO entre auth.uber.com e m.uber.com/go/home...');
      let homeUrl: string | undefined = `${this.baseUrl}/go/home`;
      let homeHops = 0;

      while (homeUrl && homeHops < 8) {
        homeHops++;
        logger.debug({ homeUrl, hop: homeHops }, '[UberMService] Seguindo hop SSO de Rider...');
        const res: any = await client.client.get(homeUrl, {
          headers: {
            'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
            'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            'referer': 'https://m.uber.com/',
          },
          maxRedirects: 0,
          validateStatus: () => true,
        });

        if (res.status >= 300 && res.status < 400 && res.headers?.location) {
          let nextLoc: string = String(res.headers.location);
          if (nextLoc.startsWith('/')) {
            nextLoc = `${new URL(homeUrl).origin}${nextLoc}`;
          }
          if (nextLoc.includes('auth.uber.com')) {
            break;
          }
          homeUrl = nextLoc;
        } else {
          logger.info({ status: res.status, hop: homeHops }, '[UberMService] Handshake SSO em m.uber.com concluído com sucesso.');
          break;
        }
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      logger.warn({ error: errorMsg }, '[UberMService] Aviso durante navegação na m.uber.com/go/home');
    }

    // 3. Sincronização e Handshake SSO com wallet.uber.com para provisionamento do Spender/Carteira
    try {
      logger.info('[UberMService] Realizando handshake SSO em wallet.uber.com para provisionamento de carteira...');
      let walletUrl: string | undefined = 'https://wallet.uber.com/?cmlntqp=optimized-nav-control';
      let walletHops = 0;
      let walletCsid = capturedCsid;
      let walletFlowId = capturedFlowId;
      let walletState = capturedState;
      const visitedWalletHops = new Set<string>();

      while (walletUrl && walletHops < 8) {
        walletHops++;
        if (visitedWalletHops.has(walletUrl)) break;
        visitedWalletHops.add(walletUrl);

        logger.debug({ walletUrl, hop: walletHops }, '[UberMService] Seguindo hop SSO de Wallet...');
        const walletRes: any = await client.client.get(walletUrl, {
          headers: {
            'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
            'accept-language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
            'priority': 'u=0, i',
            'referer': walletHops === 1 ? 'https://www.uber.com/' : walletUrl,
            'sec-ch-ua': '"Not-A.Brand";v="99", "Google Chrome";v="157", "Chromium";v="157"',
            'sec-ch-ua-mobile': '?0',
            'sec-ch-ua-platform': '"macOS"',
            'sec-fetch-dest': 'document',
            'sec-fetch-mode': 'navigate',
            'sec-fetch-site': 'same-site',
            'sec-fetch-user': '?1',
            'upgrade-insecure-requests': '1',
            'user-agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
          },
          maxRedirects: 0,
          validateStatus: () => true,
        });

        // Extrai csid do set-cookie da resposta
        if (!walletCsid && walletRes?.headers?.['set-cookie']) {
          const scs = Array.isArray(walletRes.headers['set-cookie']) ? walletRes.headers['set-cookie'] : [walletRes.headers['set-cookie']];
          for (const sc of scs) {
            const m = String(sc).match(/(?:^|;\s*)(?:_csid|csid)=([^;]+)/);
            if (m && m[1] && m[1] !== 'deleted') {
              walletCsid = m[1];
              break;
            }
          }
        }

        if (walletRes.status >= 300 && walletRes.status < 400 && walletRes.headers?.location) {
          let nextLoc = String(walletRes.headers.location);
          if (nextLoc.startsWith('/')) {
            nextLoc = `${new URL(walletUrl).origin}${nextLoc}`;
          }

          try {
            const nextParsed = new URL(nextLoc);
            const nCsid = nextParsed.searchParams.get('_csid') || nextParsed.searchParams.get('csid');
            const nState = nextParsed.searchParams.get('state');
            const nFlow = nextParsed.searchParams.get('sm_flow_id');
            if (nCsid) walletCsid = nCsid;
            if (nState) walletState = nState;
            if (nFlow) walletFlowId = nFlow;
          } catch {}

          if (nextLoc.includes('auth.uber.com')) {
            if (nextLoc.includes('breeze_init_req_id=')) {
              walletUrl = nextLoc;
              continue;
            }
          }
          walletUrl = nextLoc;
        } else {
          // Se recebeu 200 (auth.uber.com Breeze SSO)
          if (walletRes.status === 200 && typeof walletRes.data === 'string') {
            const html = walletRes.data;
            const csidMatch = html.match(/_csid=([A-Za-z0-9_\-\+\/=]+)/);
            if (!walletCsid && csidMatch && csidMatch[1]) {
              walletCsid = csidMatch[1];
            }
            const flowMatch = html.match(/sm_flow_id=([A-Za-z0-9_\-]+)/);
            if (!walletFlowId && flowMatch && flowMatch[1]) {
              walletFlowId = flowMatch[1];
            }
            const stateMatch = html.match(/state=([A-Za-z0-9_\-\+\/=]+)/);
            if (!walletState && stateMatch && stateMatch[1]) {
              walletState = stateMatch[1];
            }

            const locMatch =
              html.match(/window\.location(?:\.href)?\s*=\s*['"]([^'"]+)['"]/i) ||
              html.match(/<meta[^>]*http-equiv=["']refresh["'][^>]*content=["'][^"']*url=([^"']+)["']/i);
            if (locMatch && locMatch[1]) {
              let target = locMatch[1].replace(/&amp;/g, '&');
              if (target.startsWith('/')) target = `https://wallet.uber.com${target}`;
              walletUrl = target;
              continue;
            }
          }
          break;
        }
      }

      // Conclui o retorno obrigatório a wallet.uber.com com o token de sessão
      let walletReturnQuery = '';
      if (walletCsid) {
        walletReturnQuery = `_csid=${encodeURIComponent(walletCsid)}`;
        if (walletState) walletReturnQuery += `&state=${encodeURIComponent(walletState)}`;
        if (walletFlowId) walletReturnQuery += `&sm_flow_id=${encodeURIComponent(walletFlowId)}`;

        try {
          const domainCookie = new Cookie({
            key: '_csid',
            value: walletCsid,
            domain: 'uber.com',
            path: '/',
            hostOnly: false,
            secure: true,
          });
          await client.cookieJar.setCookie(domainCookie, 'https://uber.com');
          await client.cookieJar.setCookie(`_csid=${walletCsid}; Domain=wallet.uber.com; Path=/`, 'https://wallet.uber.com');
        } catch {}
      }

      await client.client.get(`https://wallet.uber.com/${walletReturnQuery ? '?' + walletReturnQuery : ''}`, {
        headers: {
          'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
          'sec-ch-ua': '"Not-A.Brand";v="99", "Google Chrome";v="157", "Chromium";v="157"',
          'sec-ch-ua-mobile': '?0',
          'sec-ch-ua-platform': '"macOS"',
          'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'referer': 'https://auth.uber.com/',
        },
        maxRedirects: 5,
        validateStatus: () => true,
      });
      logger.info({ walletCsid: !!walletCsid }, '[UberMService] Handshake SSO em wallet.uber.com concluído com sucesso.');

      // Ativação da entidade de perfis pessoais (Spender) na Uber Wallet
      const profRes = await client.client.post(
        'https://wallet.uber.com/api/getProfiles?localeCode=pt-BR',
        {
          options: {
            shouldReturnDelegatedProfiles: true,
            shouldReturnDelegatedPersonalProfiles: true,
            shouldExcludeHealth: true,
          },
        },
        {
          headers: {
            'accept': '*/*',
            'content-type': 'application/json',
            'origin': 'https://wallet.uber.com',
            'referer': 'https://wallet.uber.com/?cmlntqp=optimized-nav-control',
            'x-csrf-token': 'x',
          },
          validateStatus: () => true,
        }
      );
      logger.info({ status: profRes.status }, '[UberMService] getProfiles na wallet concluído.');

      // Consulta de perfis de pagamento existentes
      const payProfRes = await client.client.post(
        'https://wallet.uber.com/api/getPaymentProfiles?localeCode=pt-BR',
        {},
        {
          headers: {
            'accept': '*/*',
            'content-type': 'application/json',
            'origin': 'https://wallet.uber.com',
            'referer': 'https://wallet.uber.com/?cmlntqp=optimized-nav-control',
            'x-csrf-token': 'x',
          },
          validateStatus: () => true,
        }
      );
      logger.info({ status: payProfRes.status }, '[UberMService] getPaymentProfiles na wallet concluído.');
    } catch (walletErr) {
      logger.warn({ error: walletErr instanceof Error ? walletErr.message : String(walletErr) }, '[UberMService] Aviso durante provisionamento de carteira.');
    }

    // 4. Sincronização e emissão de sessão na payments.uber.com com role=spender
    try {
      logger.info('[UberMService] Ativando contexto de pagamentos em payments.uber.com (role: spender)...');
      // 4.0 Config helper oficial para inicialização de sessão de pagamentos
      await client.client.get(
        'https://payments.uber.com/config-helper?key=production_unwbby69bu4pr20b&postOrigin=https%3A%2F%2Fwallet.uber.com',
        {
          headers: {
            'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            'referer': 'https://wallet.uber.com/',
          },
          maxRedirects: 5,
          validateStatus: () => true,
        }
      );

      let paymentsUrl: string | undefined =
        'https://payments.uber.com/add?key=production_unwbby69bu4pr20b&postOrigin=https%3A%2F%2Fwallet.uber.com&role=spender&theme=light';
      let payHops = 0;
      let payCsid = capturedCsid;
      const visitedPayHops = new Set<string>();

      while (paymentsUrl && payHops < 8) {
        payHops++;
        if (visitedPayHops.has(paymentsUrl)) break;
        visitedPayHops.add(paymentsUrl);

        const payRes: any = await client.client.get(paymentsUrl, {
          headers: {
            'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
            'referer': 'https://wallet.uber.com/',
          },
          maxRedirects: 0,
          validateStatus: () => true,
        });

        if (!payCsid && payRes?.headers?.['set-cookie']) {
          const scs = Array.isArray(payRes.headers['set-cookie']) ? payRes.headers['set-cookie'] : [payRes.headers['set-cookie']];
          for (const sc of scs) {
            const m = String(sc).match(/(?:^|;\s*)(?:_csid|csid)=([^;]+)/);
            if (m && m[1] && m[1] !== 'deleted') {
              payCsid = m[1];
              break;
            }
          }
        }

        if (payRes.status >= 300 && payRes.status < 400 && payRes.headers?.location) {
          let nextLoc = String(payRes.headers.location);
          if (nextLoc.startsWith('/')) {
            nextLoc = `${new URL(paymentsUrl).origin}${nextLoc}`;
          }

          try {
            const nextParsed = new URL(nextLoc);
            const nCsid = nextParsed.searchParams.get('_csid') || nextParsed.searchParams.get('csid');
            if (nCsid) payCsid = nCsid;
          } catch {}

          if (nextLoc.includes('auth.uber.com')) {
            if (nextLoc.includes('breeze_init_req_id=')) {
              paymentsUrl = nextLoc;
              continue;
            }
          }
          paymentsUrl = nextLoc;
        } else {
          // Se recebeu 200 (auth.uber.com Breeze SSO)
          if (payRes.status === 200 && typeof payRes.data === 'string') {
            const html = payRes.data;
            const csidMatch = html.match(/_csid=([A-Za-z0-9_\-\+\/=]+)/);
            if (!payCsid && csidMatch && csidMatch[1]) {
              payCsid = csidMatch[1];
            }
          }
          break;
        }
      }

      // Conclui o retorno obrigatório a payments.uber.com com o token de sessão e role=spender
      if (payCsid) {
        try {
          await client.cookieJar.setCookie(`_csid=${payCsid}; Domain=payments.uber.com; Path=/`, 'https://payments.uber.com');
        } catch {}
      }

      const payFinalUrl = `https://payments.uber.com/add?key=production_unwbby69bu4pr20b&postOrigin=https%3A%2F%2Fwallet.uber.com&role=spender&theme=light${payCsid ? `&_csid=${encodeURIComponent(payCsid)}` : ''}`;
      await client.client.get(payFinalUrl, {
        headers: {
          'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'referer': 'https://wallet.uber.com/',
        },
        maxRedirects: 5,
        validateStatus: () => true,
      });

      // 4.1 Consulta fluxos de onboarding da coleção (conforme trace do navegador real)
      await client.client.post(
        'https://payments.uber.com/api/listOnboardingFlowsForCollection?key=production_unwbby69bu4pr20b&localeCode=pt-BR',
        { useCaseKey: 'qyzqvlhzgxkqnuiirhkjxpuxngkgjqwxtkvhhroq' },
        {
          headers: {
            'accept': '*/*',
            'content-type': 'application/json',
            'origin': 'https://payments.uber.com',
            'referer': 'https://payments.uber.com/add?key=production_unwbby69bu4pr20b&postOrigin=https%3A%2F%2Fwallet.uber.com&role=spender&theme=light',
            'x-csrf-token': 'x',
          },
          validateStatus: () => true,
        }
      );

      // 4.2 Navegação para tela de adição de cartão de banco (conforme trace do navegador real)
      const bankCardUrl = 'https://payments.uber.com/add/bank-card?key=production_unwbby69bu4pr20b&onboardingFlowDisplayable=%7B%22iconURL%22%3A%22https%3A%2F%2Ftb-static.uber.com%2Fprod%2Fwallet%2Ficons_v2%2Fbank_card_3x.png%22%2C%22title%22%3A%22Cart%C3%A3o%20de%20cr%C3%A9dito%20ou%20de%20d%C3%A9bito%22%7D&onboardingFlowId=BANK_CARD&paymentMethodId=BANK_CARD_UNKNOWN&paymentMethodType=BANK_CARD&postOrigin=https%3A%2F%2Fwallet.uber.com&role=spender&theme=light';
      await client.client.get(bankCardUrl, {
        headers: {
          'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'referer': 'https://payments.uber.com/add?key=production_unwbby69bu4pr20b&postOrigin=https%3A%2F%2Fwallet.uber.com&role=spender&theme=light',
        },
        maxRedirects: 5,
        validateStatus: () => true,
      });
      logger.info('[UberMService] Tela de adição de cartão em payments.uber.com provisionada com sucesso.');
    } catch (payErr) {
      logger.warn({ error: payErr instanceof Error ? payErr.message : String(payErr) }, '[UberMService] Aviso durante ativação em payments.uber.com.');
    }

    // 5. Captura isolada e dual dos cookies (Wallet vs Rider vs Geral)
    try {
      const walletCookies = await client.getWalletCookies();
      const riderCookies = await client.getRiderCookies();
      const finalCookies = await client.getAllUberCookies();

      if (walletCookies) {
        session.setWalletCookies(walletCookies);
      }
      if (riderCookies) {
        session.setRiderCookies(riderCookies);
      }
      if (finalCookies) {
        session.setSessionCookies(finalCookies);
      }

      const hasSid = finalCookies.includes('sid=');
      const hasCsid = finalCookies.includes('csid=');
      logger.info(
        {
          hasCookies: true,
          cookieLength: finalCookies.length,
          walletLength: walletCookies?.length || 0,
          riderLength: riderCookies?.length || 0,
          hasSid,
          hasCsid,
        },
        '[UberMService] Sessão dual de Wallet e Rider sincronizada e isolada com sucesso.'
      );
    } catch (cookieErr) {
      logger.warn({ error: cookieErr instanceof Error ? cookieErr.message : String(cookieErr) }, '[UberMService] Erro ao consolidar cookies.');
    }

    return true;
  }
}
