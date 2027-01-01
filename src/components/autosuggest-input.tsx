'use client';

import { useId, type InputHTMLAttributes } from 'react';

type AutosuggestInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'list'> & {
  suggestions: string[];
};

export function AutosuggestInput({ suggestions, ...props }: AutosuggestInputProps) {
  const listId = useId();

  return (
    <>
      <input {...props} list={listId} autoComplete="off" />
      <datalist id={listId}>
        {suggestions.map((item) => (
          <option value={item} key={item} />
        ))}
      </datalist>
    </>
  );
}
