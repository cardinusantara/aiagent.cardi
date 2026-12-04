'use client';

import React, { useEffect, useRef, useState } from 'react';

export interface SelectedBusiness {
  name: string;
  placeId: string;
  reviewUrl: string;
}

interface BusinessSearchProps {
  onSelect: (business: SelectedBusiness) => void;
  selectedBusinessName?: string;
  label?: string;
  placeholder?: string;
}

interface FormattableText {
  text?: string;
  toString(): string;
}

interface PlaceDetails {
  id?: string;
  displayName?: string;
  formattedAddress?: string;
  location?: unknown;
  googleMapsURI?: string;
  fetchFields(options: { fields: string[] }): Promise<unknown>;
}

interface PlacePrediction {
  placeId?: string;
  text?: FormattableText;
  mainText?: FormattableText;
  secondaryText?: FormattableText;
  toPlace(): PlaceDetails;
}

interface AutocompleteSuggestionItem {
  placePrediction?: PlacePrediction;
}

interface AutocompleteSuggestionStatic {
  fetchAutocompleteSuggestions(request: {
    input: string;
    includedRegionCodes?: string[];
  }): Promise<{ suggestions: AutocompleteSuggestionItem[] }>;
}

interface PlacesLibrary {
  AutocompleteSuggestion: AutocompleteSuggestionStatic;
}

declare global {
  interface Window {
    google?: {
      maps?: {
        importLibrary?: (libraryName: string) => Promise<unknown>;
        places?: {
          AutocompleteSuggestion?: AutocompleteSuggestionStatic;
        };
      };
    };
  }
}

export default function BusinessSearch({
  onSelect,
  selectedBusinessName,
  label = 'Nama Bisnis',
  placeholder = 'Ketik nama bisnis untuk cari otomatis',
}: BusinessSearchProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const autocompleteSuggestionRef = useRef<AutocompleteSuggestionStatic | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestQueryIdRef = useRef<number>(0);

  const [isLoaded, setIsLoaded] = useState<boolean>(false);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [isFetchingDetails, setIsFetchingDetails] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [inputValue, setInputValue] = useState<string>(selectedBusinessName || '');
  const [prevBusinessName, setPrevBusinessName] = useState<string | undefined>(selectedBusinessName);
  const [suggestions, setSuggestions] = useState<PlacePrediction[]>([]);
  const [isDropdownOpen, setIsDropdownOpen] = useState<boolean>(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);

  // Sync state with prop during render (React recommended pattern for state adjustment from props)
  if (selectedBusinessName !== prevBusinessName) {
    setPrevBusinessName(selectedBusinessName);
    setInputValue(selectedBusinessName || '');
  }

  const apiKey =
    import.meta.env.PUBLIC_GOOGLE_PLACES_API_KEY ||
    process.env.NEXT_PUBLIC_GOOGLE_PLACES_API_KEY ||
    '';
  const apiKeyError = !apiKey ? 'Google Places API Key belum dikonfigurasi pada .env.local' : null;
  const displayError = apiKeyError || loadError;

  useEffect(() => {
    if (!apiKey) {
      return;
    }

    let isMounted = true;
    let isInitializing = false;
    let pollInterval: ReturnType<typeof setInterval> | null = null;
    const scriptId = 'google-maps-places-script';

    const stopPolling = () => {
      if (pollInterval) {
        clearInterval(pollInterval);
        pollInterval = null;
      }
    };

    const initPlacesLibrary = async () => {
      if (!isMounted || isInitializing || autocompleteSuggestionRef.current) return;

      const directSuggestion = window.google?.maps?.places?.AutocompleteSuggestion;
      if (directSuggestion) {
        autocompleteSuggestionRef.current = directSuggestion;
        setIsLoaded(true);
        setLoadError(null);
        stopPolling();
        return;
      }

      if (!window.google?.maps?.importLibrary) return;

      isInitializing = true;
      try {
        const placesLib = (await window.google.maps.importLibrary('places')) as Partial<PlacesLibrary>;
        const suggestionClass =
          placesLib?.AutocompleteSuggestion || window.google?.maps?.places?.AutocompleteSuggestion;

        if (!isMounted) return;

        if (!suggestionClass) {
          throw new Error('AutocompleteSuggestion tidak tersedia pada Places API.');
        }

        autocompleteSuggestionRef.current = suggestionClass;
        setIsLoaded(true);
        setLoadError(null);
        stopPolling();
      } catch (err) {
        if (!isMounted) return;
        console.error('Failed to initialize Google Places API (New):', err);
        setLoadError('Gagal menginisialisasi Google Places API (New)');
        stopPolling();
      } finally {
        isInitializing = false;
      }
    };

    if (window.google?.maps?.places?.AutocompleteSuggestion || window.google?.maps?.importLibrary) {
      void initPlacesLibrary();
      return () => {
        isMounted = false;
      };
    }

    let script = document.getElementById(scriptId) as HTMLScriptElement | null;

    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places&language=id&loading=async`;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    const handleScriptLoad = () => {
      void initPlacesLibrary();
    };

    const handleScriptError = () => {
      if (!isMounted) return;
      stopPolling();
      setLoadError('Gagal memuat Google Maps API. Periksa koneksi atau API Key Anda.');
    };

    script.addEventListener('load', handleScriptLoad);
    script.addEventListener('error', handleScriptError);

    // Fallback check in case the static/pre-existing script already loaded before listeners attached
    let elapsedMs = 0;
    pollInterval = setInterval(() => {
      elapsedMs += 100;
      if (window.google?.maps?.places?.AutocompleteSuggestion || window.google?.maps?.importLibrary) {
        void initPlacesLibrary();
      } else if (elapsedMs >= 15000) {
        stopPolling();
        if (isMounted && !autocompleteSuggestionRef.current) {
          setLoadError('Waktu koneksi ke Google Maps Places habis. Periksa koneksi atau API Key Anda.');
        }
      }
    }, 100);

    return () => {
      isMounted = false;
      stopPolling();
      if (script) {
        script.removeEventListener('load', handleScriptLoad);
        script.removeEventListener('error', handleScriptError);
      }
    };
  }, [apiKey]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setInputValue(value);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    const trimmed = value.trim();
    if (trimmed.length < 3) {
      latestQueryIdRef.current += 1;
      setSuggestions([]);
      setIsDropdownOpen(false);
      setIsSearching(false);
      setActiveIndex(-1);
      return;
    }

    if (!autocompleteSuggestionRef.current) {
      return;
    }

    setIsSearching(true);
    debounceTimerRef.current = setTimeout(async () => {
      const currentQueryId = ++latestQueryIdRef.current;

      try {
        const { suggestions: rawSuggestions } =
          await autocompleteSuggestionRef.current!.fetchAutocompleteSuggestions({
            input: trimmed,
            includedRegionCodes: ['id'],
          });

        if (currentQueryId !== latestQueryIdRef.current) return;

        const predictions = (rawSuggestions || [])
          .map((item) => item.placePrediction)
          .filter((prediction): prediction is PlacePrediction => Boolean(prediction));

        setSuggestions(predictions);
        setIsDropdownOpen(true);
        setActiveIndex(-1);
        setLoadError(null);
      } catch (err) {
        if (currentQueryId !== latestQueryIdRef.current) return;
        console.error('Failed to fetch autocomplete suggestions:', err);
        setSuggestions([]);
        setIsDropdownOpen(false);
        setLoadError('Gagal mencari bisnis melalui Google Places API.');
      } finally {
        if (currentQueryId === latestQueryIdRef.current) {
          setIsSearching(false);
        }
      }
    }, 300);
  };

  const handleSelectPrediction = async (prediction: PlacePrediction) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    setIsDropdownOpen(false);
    setSuggestions([]);
    setActiveIndex(-1);
    setIsFetchingDetails(true);
    setLoadError(null);

    try {
      const place = prediction.toPlace();
      await place.fetchFields({
        fields: ['id', 'displayName', 'formattedAddress', 'location', 'googleMapsURI'],
      });

      const placeId = place.id || prediction.placeId;
      const name =
        place.displayName ||
        prediction.mainText?.text ||
        prediction.text?.toString() ||
        '';

      if (!placeId || !name) {
        throw new Error('Detail tempat tidak lengkap.');
      }

      const reviewUrl = `https://search.google.com/local/writereview?placeid=${placeId}`;

      setInputValue(name);
      onSelect({
        name,
        placeId,
        reviewUrl,
      });
    } catch (err) {
      console.error('Failed to fetch place details:', err);
      setLoadError('Gagal memuat detail bisnis. Silakan coba pilih kembali.');
    } finally {
      setIsFetchingDetails(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && isDropdownOpen && suggestions.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
      return;
    }

    if (e.key === 'ArrowUp' && isDropdownOpen && suggestions.length > 0) {
      e.preventDefault();
      setActiveIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
      return;
    }

    if (e.key === 'Escape') {
      setIsDropdownOpen(false);
      return;
    }

    // Prevent submitting parent form when choosing autocomplete options via Enter
    if (e.key === 'Enter') {
      e.preventDefault();
      if (isDropdownOpen && activeIndex >= 0 && suggestions[activeIndex]) {
        void handleSelectPrediction(suggestions[activeIndex]);
      }
    }
  };

  const handleClear = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    latestQueryIdRef.current += 1;
    setInputValue('');
    setSuggestions([]);
    setIsDropdownOpen(false);
    setIsSearching(false);
    setActiveIndex(-1);
    if (inputRef.current) inputRef.current.focus();
  };

  return (
    <div className="w-full space-y-2">
      <label
        htmlFor="business-search-input"
        className="block text-sm font-semibold text-zinc-700 dark:text-zinc-200"
      >
        {label}
      </label>

      <div ref={containerRef} className="relative">
        <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-zinc-400 dark:text-zinc-500">
          <svg
            className="h-5 w-5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 103.5 3.5a7.5 7.5 0 0013.15 13.15z"
            />
          </svg>
        </div>

        <input
          ref={inputRef}
          id="business-search-input"
          type="text"
          value={inputValue}
          onChange={handleInputChange}
          onFocus={() => {
            if (suggestions.length > 0 && inputValue.trim().length >= 3) {
              setIsDropdownOpen(true);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={isDropdownOpen}
          className="w-full rounded-xl border border-zinc-200 bg-white py-3 pl-11 pr-10 text-sm text-zinc-900 shadow-sm transition-all placeholder:text-zinc-400 focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-500/10 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white dark:placeholder:text-zinc-500 dark:focus:border-blue-400 dark:focus:ring-blue-400/20"
        />

        {(isSearching || isFetchingDetails) ? (
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3.5 text-blue-500 dark:text-blue-400">
            <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
          </div>
        ) : (
          inputValue && (
            <button
              type="button"
              onClick={handleClear}
              className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-zinc-400 hover:text-zinc-600 dark:text-zinc-500 dark:hover:text-zinc-300"
              title="Hapus pencarian"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                  clipRule="evenodd"
                />
              </svg>
            </button>
          )
        )}

        {isDropdownOpen && (
          <div
            role="listbox"
            aria-label="Saran lokasi bisnis"
            className="absolute left-0 right-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
          >
            {suggestions.length > 0 ? (
              <ul className="max-h-64 divide-y divide-zinc-100 overflow-y-auto dark:divide-zinc-800">
                {suggestions.map((prediction, index) => {
                  const mainText =
                    prediction.mainText?.text ||
                    prediction.text?.toString() ||
                    '';
                  const secondaryText = prediction.secondaryText?.text || '';
                  const isActive = index === activeIndex;

                  return (
                    <li key={prediction.placeId || `${mainText}-${index}`}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        onClick={() => void handleSelectPrediction(prediction)}
                        className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors ${
                          isActive
                            ? 'bg-zinc-100 dark:bg-zinc-800'
                            : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <svg
                          className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400 dark:text-zinc-500"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"
                          />
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"
                          />
                        </svg>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-zinc-900 dark:text-white">
                            {mainText}
                          </div>
                          {secondaryText && (
                            <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                              {secondaryText}
                            </div>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="px-4 py-3 text-xs text-zinc-500 dark:text-zinc-400">
                Bisnis tidak ditemukan. Coba ketik nama atau kota yang lebih spesifik.
              </div>
            )}

            <div className="flex items-center justify-end gap-1.5 border-t border-zinc-100 bg-zinc-50/80 px-3 py-1.5 text-[10px] font-medium text-zinc-400 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-500">
              <span>Powered by</span>
              <span className="font-semibold tracking-tight text-zinc-600 dark:text-zinc-300">
                Google
              </span>
            </div>
          </div>
        )}
      </div>

      {!displayError && isLoaded && inputValue.trim().length > 0 && inputValue.trim().length < 3 && (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Ketik minimal 3 karakter untuk mencari bisnis...
        </p>
      )}

      {displayError && (
        <div className="flex items-start gap-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          <svg
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
            />
          </svg>
          <span>{displayError}</span>
        </div>
      )}

      {!displayError && !isLoaded && apiKey && (
        <p className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
          <span className="inline-block h-2 w-2 animate-ping rounded-full bg-blue-500" />
          Menghubungkan ke Google Maps Places...
        </p>
      )}
    </div>
  );
}
