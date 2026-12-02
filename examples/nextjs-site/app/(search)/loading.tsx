import styles from './loading.module.css';

/** While the search runs: the grid's shape, so the page doesn't jump. */
export default function Loading() {
    return (
        <div className={styles.skeleton} aria-busy="true" aria-label="Loading stays">
            {Array.from({ length: 6 }, (_, index) => (
                <div key={index} className={styles.card}>
                    <div className={styles.photo} />
                    <div className={styles.line} />
                    <div className={`${styles.line} ${styles.short}`} />
                </div>
            ))}
        </div>
    );
}
