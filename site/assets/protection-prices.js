/* Prices for individual protection zones; handles are priced per piece. */
(function (root) {
  'use strict';
  const zones = {
  "hood": {
    "name": "Капот",
    "price": 15000
  },
  "lights": {
    "name": "Фары",
    "price": 5000
  },
  "fenders": {
    "name": "Передние крылья",
    "price": 14000
  },
  "pillars": {
    "name": "Стойки",
    "price": 5000
  },
  "mirrors": {
    "name": "Зеркала",
    "price": 4000
  },
  "sills": {
    "name": "Пороги",
    "price": 2000
  },
  "loading": {
    "name": "Зона погрузки",
    "price": 2000
  },
  "handles": {
    "name": "Под ручками",
    "price": 1000
  },
  "roof": {
    "name": "Полоса на крышу",
    "price": 3000
  },
  "bumper": {
    "name": "Передний бампер",
    "price": 15000
  }
};
  Object.values(zones).forEach(Object.freeze);
  const api = Object.freeze({
    zones: Object.freeze(zones),
    promotion: Object.freeze({ price: 40000 }),
    handlesCount: value => Math.max(1, Math.min(4, parseInt(value, 10) || 1))
  });
  root.XamProtectionPrices = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(globalThis);
