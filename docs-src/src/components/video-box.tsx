import { CSSProperties, useEffect, useRef, useState } from 'react';
import { triggerTrackingEvent } from './trigger-event';
import { VideoPlayButton } from './video-button';
import { Modal } from './modal';
import { JsonLd } from './json-ld';

export type VideoBoxProps = {
    dark: boolean;
    videoId: string;
    title: string;
    duration: string;
    // in seconds
    startAt?: number;
    // (optional) longer description of the video, used for the VideoObject JSON-LD
    description?: string;
    /**
     * Date the video was published, for example '2024-05-01'.
     * Required because Google reports a VideoObject
     * without an uploadDate as invalid.
     */
    uploadDate: string;
    /**
     * (optional) Language code like 'en' for videos that are spoken in another language.
     * The embedded player then uses this language for its interface and its
     * audio track selection, and it shows the captions in this language.
     */
    language?: string;
    /**
     * (optional) Hides the title below the thumbnail.
     * [default=false]
     */
    hideTitle?: boolean;
    /**
     * (optional) 'large' fills the width of the parent with a 16:9 thumbnail,
     * used for example in the hero of landing pages.
     * [default='small']
     */
    size?: 'small' | 'large';
    /**
     * (optional) Image URL that replaces the default thumbnail.
     */
    thumbnail?: string;
    /**
     * (optional) Called when the video is opened.
     */
    onOpen?: () => void;
    className?: string;
};

/**
 * Google requires the uploadDate of a VideoObject as a full ISO 8601
 * date and time with a timezone. A date without a time, like '2024-05-01',
 * is reported as invalid, so it is set to midnight UTC of that day.
 */
function toIsoUploadDate(uploadDate: string): string {
    return /^\d{4}-\d{2}-\d{2}$/.test(uploadDate) ? uploadDate + 'T00:00:00Z' : uploadDate;
}

/**
 * Converts a human duration like '3:45' or '1:02:30' into the ISO 8601
 * duration format ('PT3M45S') that schema.org VideoObject expects.
 */
function toIsoDuration(duration: string): string | undefined {
    if (!duration) {
        return undefined;
    }
    const parts = duration.split(':').map(part => parseInt(part, 10));
    if (parts.length === 0 || parts.length > 3 || parts.some(part => isNaN(part))) {
        return undefined;
    }
    // left-pad to [hours, minutes, seconds]
    while (parts.length < 3) {
        parts.unshift(0);
    }
    const [hours, minutes, seconds] = parts;
    const result = `PT${hours ? hours + 'H' : ''}${minutes ? minutes + 'M' : ''}${seconds ? seconds + 'S' : ''}`;
    return result === 'PT' ? 'PT0S' : result;
}

type VideoModalProps = {
    open: boolean;
    videoId: string;
    title: string;
    startAt?: number;
    language?: string;
    /**
     * (optional) Starts the video without sound.
     * Browsers block autoplay with sound when the visitor has not
     * interacted with the page, so a modal that opens without
     * a click must be muted to start playing.
     * [default=false]
     */
    muted?: boolean;
    onClose: (e: React.SyntheticEvent) => void;
};


const styles: Record<string, CSSProperties> = {
    container: {
        display: 'flex',
        flexDirection: 'column',
        padding: '12px 12px 6px 12px',
        width: '275px',
        cursor: 'pointer',
        boxSizing: 'content-box',
    },
    thumbnailWrapper: {
        position: 'relative',
        width: '100%',
        height: '155px',
        overflow: 'hidden',
        backgroundColor: '#000',
    },
    thumbnail: {
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        objectPosition: 'center',
        display: 'block',
        userDrag: 'none',
        userSelect: 'none',
        WebkitUserDrag: 'none',
    } as any,
    playButton: {
        position: 'absolute',
        top: '50%',
        left: '50%',
        width: '50px',
        height: '50px',
        borderRadius: '50%',
        backgroundColor: '#ED168F',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transform: 'translate(-50%, -50%)',
    },
    duration: {
        position: 'absolute',
        bottom: '0px',
        right: 0,
        fontSize: '0.875rem',
        fontWeight: 'bold',
        paddingLeft: 8,
        paddingRight: 2,
    },
    title: {
        marginTop: 5,
        fontSize: 16,
        fontWeight: 700,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
    },
};

/**
 * Sharp SVG versions of video thumbnails. Videos without an entry use
 * the JPEG that the docs build downloads from YouTube.
 */
const VIDEO_TEASERS: { [videoId: string]: string; } = {
    tj7AaDDHv2g: '/files/video-teasers/tj7AaDDHv2g.svg',
};

export function VideoBox({ videoId, title, duration, startAt, dark, description, uploadDate, language, hideTitle, size, thumbnail, onOpen, className }: VideoBoxProps) {
    const large = size === 'large';
    const [isHovered, setIsHovered] = useState(false);
    const [isOpen, setIsOpen] = useState(false);

    const isoDuration = toIsoDuration(duration);
    if (!uploadDate) {
        /**
         * Thrown at build time so that a video
         * without an upload date cannot be deployed.
         */
        throw new Error('VideoBox: uploadDate is required (' + videoId + ')');
    }
    const isoUploadDate = toIsoUploadDate(uploadDate);
    const videoJsonLd = {
        '@context': 'https://schema.org',
        '@type': 'VideoObject',
        name: title,
        description: description || title,
        thumbnailUrl: `https://rxdb.info/files/video-thumbnails/${videoId}.jpg`,
        contentUrl: `https://www.youtube.com/watch?v=${videoId}`,
        embedUrl: `https://www.youtube.com/embed/${videoId}`,
        ...(isoDuration ? { duration: isoDuration } : {}),
        uploadDate: isoUploadDate,
    };

    return (
        <div
            className={'rxui-video-box' + (className ? ' ' + className : '')}
            style={{
                ...styles.container,
                ...(large ? { width: '100%', boxSizing: 'border-box', padding: hideTitle ? 0 : '0 0 6px 0' } : {}),
                ...(hideTitle && !large ? { paddingBottom: 12 } : {}),
                backgroundColor: dark ? 'var(--bg-color)' : 'var(--bg-color-dark)',
            }}
            role="button"
            tabIndex={0}
            aria-label={'Play video: ' + title}
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            onFocus={() => setIsHovered(true)}
            onBlur={() => setIsHovered(false)}
            onKeyDown={(e) => {
                if (!isOpen && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    setIsOpen(true);
                    onOpen?.();
                }
            }}
            onClick={() => {
                if (!isOpen) {
                    onOpen?.();
                }
                setIsOpen(true);
            }}
        >
            <JsonLd data={videoJsonLd} />
            <div style={{ textDecoration: 'none', color: 'inherit' }}>
                <div style={{
                    ...styles.thumbnailWrapper,
                    ...(large ? { height: 'auto', aspectRatio: '16 / 9', border: '2px solid #2c3550', boxShadow: '0 30px 80px rgba(0, 0, 0, 0.45)' } : {}),
                }}>
                    <img
                        /**
                         * The thumbnails are downloaded at build time by
                         * scripts/docs-download-video-thumbnails.mjs and served
                         * from the docs host itself, because the YouTube CDN
                         * (i3.ytimg.com) is blocked in China.
                         */
                        src={thumbnail ?? VIDEO_TEASERS[videoId] ?? `/files/video-thumbnails/${videoId}.jpg`}
                        alt={title}
                        style={{
                            ...styles.thumbnail,
                            transform: `scale(${isHovered ? 1.1 : 1})`,
                            transition: 'transform 0.2s ease-in-out',
                        }}
                        loading={large ? 'eager' : 'lazy'}
                        decoding="async"
                        fetchPriority={large ? 'high' : 'low'}
                    />
                    <div
                        style={{
                            ...styles.playButton,
                            ...(large ? { width: 84, height: 84 } : {}),
                        }}
                    >
                        <VideoPlayButton size={large ? 84 : 50} />
                    </div>
                    <div
                        style={{
                            ...styles.duration,
                            backgroundColor: dark ? 'var(--bg-color)' : 'var(--bg-color-dark)',
                        }}
                    >
                        {duration}
                    </div>
                </div>
                {hideTitle ? null : <div style={styles.title}>{title}</div>}
            </div>

            {isOpen ? (
                <VideoModal
                    open={isOpen}
                    videoId={videoId}
                    title={title}
                    startAt={startAt}
                    language={language}
                    onClose={(e) => {
                        e.stopPropagation();
                        setIsOpen(false);
                    }}
                />
            ) : null}
        </div>
    );
}



export function VideoModal({ open, videoId, title, startAt, language, muted, onClose }: VideoModalProps) {
    const watchTimeoutRef = useRef<number | null>(null);
    const openedTrackedRef = useRef(false);
    const watchSeconds = 25;

    // Track "open_video" once per open session + start the 20s timer
    useEffect(() => {
        if (!open) {
            // reset per-session state when closed
            openedTrackedRef.current = false;

            if (watchTimeoutRef.current !== null) {
                clearTimeout(watchTimeoutRef.current);
                watchTimeoutRef.current = null;
            }
            return;
        }

        // modal just opened (or is open)
        if (!openedTrackedRef.current) {
            openedTrackedRef.current = true;
            triggerTrackingEvent('open_video', 0.10);
            triggerTrackingEvent('open_video_' + videoId, 0.05, 1);
        }

        watchTimeoutRef.current = window.setTimeout(() => {
            triggerTrackingEvent('watch_video_x_secs', 1, 1, 'Lead');
            triggerTrackingEvent('watch_video_' + watchSeconds + '_secs', 1, 1);
            triggerTrackingEvent('watch_video_' + videoId + '_' + watchSeconds + '_secs', 1, 0);
        }, watchSeconds * 1000);

        return () => {
            if (watchTimeoutRef.current !== null) {
                clearTimeout(watchTimeoutRef.current);
                watchTimeoutRef.current = null;
            }
        };
    }, [open, videoId]);

    if (!open) return null;

    return (
        <Modal
            className="rxui-video-modal"
            open={open}
            onCancel={onClose}
            width="auto"
            style={{ maxWidth: '90%' }}
            title={title}
        >
            <center>
                <iframe
                    style={{
                        width: '100%',
                        maxWidth: '90vw',
                        maxHeight: '80vh',
                        aspectRatio: '16 / 9',
                        height: 'auto',
                        borderRadius: '0px',
                    }}
                    src={
                        'https://www.youtube.com/embed/' +
                        videoId +
                        '?autoplay=1&modestbranding=1&rel=0&start=' +
                        (startAt ? startAt : 0) +
                        (muted ? '&mute=1' : '') +
                        (language ? '&hl=' + language + '&cc_lang_pref=' + language + '&cc_load_policy=1' : '')
                    }
                    title="YouTube video player"
                    frameBorder="0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allowFullScreen
                />
            </center>
        </Modal>
    );
}
