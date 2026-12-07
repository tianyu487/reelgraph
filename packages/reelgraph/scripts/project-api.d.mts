import type { AddressInfo } from 'node:net';
import type { Plugin } from 'vite';
/** The URL of a listening server: wildcards become loopback, IPv6 goes in brackets. */
export function serverUrl(address: AddressInfo | string | null | undefined): string;
export function projectApi(opts: { projectDir: string }): Plugin;
