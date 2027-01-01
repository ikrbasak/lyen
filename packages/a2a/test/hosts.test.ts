import { describe, expect, test } from 'vitest';
import { allows, ispublic, rule } from '#src/hosts';

function fits(host: string, url: string): boolean {
  return allows([rule(host)], new URL(url));
}

describe('hosts', () => {
  test('allow the addresses they name', () => {
    const pairs = [
      ['shop.example', 'https://shop.example/a'],
      ['shop.example', 'http://SHOP.example./a'],
      ['shop.example', 'https://shop.example:443/'],
      ['shop.example:443', 'https://shop.example/'],
      ['shop.example:8080', 'http://shop.example:8080/'],
      ['*.shop.example', 'https://a.b.shop.example/'],
      ['*', 'https://anything.example/'],
      ['münchen.example', 'https://xn--mnchen-3ya.example/'],
      ['[::1]:80', 'http://[::1]/'],
    ] as const;
    const wrong = pairs.filter(([host, url]) => !fits(host, url));

    expect(wrong).toStrictEqual([]);
  });

  test('allow no others', () => {
    const pairs = [
      ['shop.example', 'https://shop.example.evil.example/'],
      ['shop.example', 'https://evilshop.example/'],
      ['shop.example', 'https://a.shop.example/'],
      ['shop.example', 'https://shop.example:8443/'],
      ['shop.example', 'https://evil.example/?shop.example'],
      ['shop.example', 'https://shop.example@evil.example/'],
      ['*.shop.example', 'https://shop.example/'],
      ['*.shop.example', 'https://evilshop.example/'],
      ['*', 'ftp://shop.example/'],
      ['*', 'file:///etc/passwd'],
      ['*', 'https://shop.example:8443/'],
    ] as const;
    const wrong = pairs.filter(([host, url]) => fits(host, url));

    expect(wrong).toStrictEqual([]);
  });

  test('can be public', () => {
    const ips = ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111'];

    expect(ips.filter((ip) => !ispublic(ip))).toStrictEqual([]);
  });

  test('are public only outside of private ranges', () => {
    const ips = [
      '0.0.0.0',
      '10.1.2.3',
      '100.64.0.1',
      '127.9.9.9',
      '169.254.169.254',
      '172.31.255.255',
      '192.168.1.1',
      '224.0.0.1',
      '255.255.255.255',
      '::',
      '::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '64:ff9b::7f00:1',
      '2002:7f00:1::',
      'fd00::1',
      'fe80::1',
      'ff02::1',
    ];

    expect(ips.filter((ip) => ispublic(ip))).toStrictEqual([]);
  });
});
