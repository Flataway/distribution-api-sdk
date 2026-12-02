import './globals.css';

import type { Metadata } from 'next';
import { Figtree, IBM_Plex_Mono, Young_Serif } from 'next/font/google';
import Link from 'next/link';
import type { ReactNode } from 'react';

import styles from './layout.module.css';

// Three faces, as tokens: a display face for names and headings, a body face,
// and a mono face for dates and booking codes. Swap them here.
const display = Young_Serif({ subsets: ['latin'], weight: '400', variable: '--font-display' });
const body = Figtree({ subsets: ['latin'], variable: '--font-body' });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-mono' });

export const metadata: Metadata = {
    title: { default: 'Stays', template: '%s · Stays' },
    description: 'Holiday homes, free for your dates.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
    return (
        <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable}`}>
            <body>
                <header className={styles.header}>
                    <Link href="/" className={styles.brand}>
                        Stays
                    </Link>
                </header>
                <main className={styles.main}>{children}</main>
                <footer className={styles.footer}>
                    <p className="muted">An example built with the OnSeason Distribution API SDK.</p>
                </footer>
            </body>
        </html>
    );
}
