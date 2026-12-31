import React from 'react';
import { DictionaryEntry } from '@/lib/types';
import { WordLink } from '@/components/ui/WordLink';

interface PageColumnProps {
  entries: DictionaryEntry[];
  highlightedWord?: string;
  onSelectWord?: (headword: string) => void;
}

export const PageColumn: React.FC<PageColumnProps> = ({
  entries,
  highlightedWord,
  onSelectWord,
}) => {
  const normHighlight = highlightedWord?.toLowerCase().trim();

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
      {entries.map((entry) => {
        const isHighlighted = normHighlight && entry.normalized === normHighlight;

        return (
          <p
            key={entry.id}
            className="entry-text"
            style={{
              cursor: onSelectWord ? 'pointer' : 'default',
              userSelect: 'text',
            }}
            onClick={() => onSelectWord && onSelectWord(entry.headword)}
          >
            {/* The headword is the entry's link: keyboard and screen-reader users open the word card from it (a click
                anywhere on the entry still works), and search engines follow it to the word's page. Its plain click goes
                on to the paragraph's handler. Page-turn copies have no onSelectWord and stay plain text. */}
            {onSelectWord ? (
              <WordLink headword={entry.headword} className="entry-open">
                <b className={`entry-headword ${isHighlighted ? 'pencil-underlined' : ''}`}>{entry.headword}</b>
              </WordLink>
            ) : (
              <b className={`entry-headword ${isHighlighted ? 'pencil-underlined' : ''}`}>{entry.headword}</b>
            )}{' '}
            <span className="entry-pronunciation" lang="hi">{entry.pronunciation_deva}</span>{' '}
            <i className="entry-pos">{entry.pos}</i>{' '}
            <span>{entry.definition_en}</span>{' '}
            <span className="entry-hindi" lang="hi">{entry.meaning_hi}</span>
          </p>
        );
      })}
    </div>
  );
};
