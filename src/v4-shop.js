import { ACTION_CARDS, LANGUAGE_CARDS } from './language-cards.js';
import { createEmptyProfile } from './profile.js';
import { hashSeed as hashText } from './rng.js';

export const LANGUAGE_LIMIT = 5;
export const ACTION_LIMIT = 3;


/** W wyzwaniu dziennym sklep ma tylko karty dostępne od początku. */
function offerPool(profile, mode) {
  const unlocked = new Set((mode === 'daily' ? createEmptyProfile() : profile)?.unlockedCardIds ?? []);
  const language = Object.values(LANGUAGE_CARDS)
    .filter(card => unlocked.has(card.id))
    .map(item => ({ type: 'language', item }));
  const actions = Object.values(ACTION_CARDS)
    .map(item => ({ type: 'action', item }));
  return [...language, ...actions];
}

function offersFor(profile, seed, mode) {
  const pool = offerPool(profile, mode);
  const start = hashText(seed) % pool.length;
  return [0, 1, 2].map(offset => pool[(start + offset * 5) % pool.length]);
}

export function getInterest(ink) {
  return Math.min(5, Math.floor(Math.max(0, Number(ink) || 0) / 5));
}

export function createShop({ profile, mode, seed, rerolls = 0 } = {}) {
  return {
    offers: offersFor(profile, `${seed}:${rerolls}`, mode),
    rerolls,
    rerollCost: 2,
  };
}

/** Powód, dla którego oferty nie można kupić, albo null. */
export function purchaseBlock(state, offer) {
  const language = state.languageCardIds ?? [];
  if (offer.type === 'language' && language.includes(offer.item.id)) return 'Masz już tę kartę';
  if (offer.type === 'language' && language.length >= LANGUAGE_LIMIT) return `Masz już ${LANGUAGE_LIMIT} kart językowych`;
  if (offer.type === 'action' && (state.actionCardIds ?? []).length >= ACTION_LIMIT) return `Masz już ${ACTION_LIMIT} karty działań`;
  if ((state.ink ?? 0) < offer.item.cost) return 'Za mało atramentu';
  return null;
}

export function buyOffer(state, offer) {
  const cost = offer?.item?.cost ?? Infinity;
  if (!offer?.item || purchaseBlock(state, offer)) return { ...state, bought: false };
  if (offer.type === 'language') {
    return {
      ...state,
      ink: state.ink - cost,
      languageCardIds: [...(state.languageCardIds ?? []), offer.item.id],
      bought: true,
    };
  }
  if (offer.type === 'action') {
    return {
      ...state,
      ink: state.ink - cost,
      actionCardIds: [...(state.actionCardIds ?? []), offer.item.id],
      bought: true,
    };
  }
  return { ...state, bought: false };
}

export function rerollShop({ shop, ink, profile, mode, seed = 'shop' }) {
  if (ink < shop.rerollCost) return { shop, ink };
  const rerolls = shop.rerolls + 1;
  return {
    ink: ink - shop.rerollCost,
    shop: createShop({ profile, mode, seed, rerolls }),
  };
}
