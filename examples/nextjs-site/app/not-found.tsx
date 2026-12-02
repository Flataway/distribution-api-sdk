import Link from 'next/link';

import styles from './status.module.css';

export default function NotFound() {
    return (
        <section className={styles.message}>
            <h1>That stay isn’t here</h1>
            <p className="muted">It may have been taken off the site, or the link is wrong.</p>
            <Link className="button" href="/">
                See all stays
            </Link>
        </section>
    );
}
