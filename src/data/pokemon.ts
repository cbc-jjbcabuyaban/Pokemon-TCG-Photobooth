/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface RealPokemon {
  id: number;
  pokedexNo: string;
  name: string;
  category: string;
  type: string;
  cheer: string;
  animatedSprite: string;
  staticSprite: string;
  officialArtwork: string;
  themeColor: string;
}

export const REAL_POKEMON_LIST: RealPokemon[] = [
  {
    id: 25,
    pokedexNo: '#025',
    name: 'Pikachu',
    category: 'Mouse Pokémon',
    type: 'Electric',
    cheer: 'Pika-pika! Strike your best victory pose!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/25.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/25.png',
    themeColor: '#ffcb05'
  },
  {
    id: 133,
    pokedexNo: '#133',
    name: 'Eevee',
    category: 'Evolution Pokémon',
    type: 'Normal',
    cheer: 'Eev-vee! Cute smile and infinite potential!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/133.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/133.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/133.png',
    themeColor: '#d97706'
  },
  {
    id: 6,
    pokedexNo: '#006',
    name: 'Charizard',
    category: 'Flame Pokémon',
    type: 'Fire',
    cheer: 'Rooaaar! Unleash pure champion fire!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/6.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/6.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/6.png',
    themeColor: '#ea580c'
  },
  {
    id: 94,
    pokedexNo: '#094',
    name: 'Gengar',
    category: 'Shadow Pokémon',
    type: 'Ghost',
    cheer: 'Hehehe! Flash your cheekiest grin!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/94.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/94.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/94.png',
    themeColor: '#7e22ce'
  },
  {
    id: 143,
    pokedexNo: '#143',
    name: 'Snorlax',
    category: 'Sleeping Pokémon',
    type: 'Normal',
    cheer: 'Yaaawn... Big smile, unstoppable power!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/143.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/143.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/143.png',
    themeColor: '#0d9488'
  },
  {
    id: 7,
    pokedexNo: '#007',
    name: 'Squirtle',
    category: 'Tiny Turtle Pokémon',
    type: 'Water',
    cheer: 'Squirtle squirt! Cool, crisp, and confident!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/7.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/7.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/7.png',
    themeColor: '#0284c7'
  },
  {
    id: 1,
    pokedexNo: '#001',
    name: 'Bulbasaur',
    category: 'Seed Pokémon',
    type: 'Grass',
    cheer: 'Bulba-saur! Natural charm number one!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/1.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/1.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/1.png',
    themeColor: '#16a34a'
  },
  {
    id: 4,
    pokedexNo: '#004',
    name: 'Charmander',
    category: 'Lizard Pokémon',
    type: 'Fire',
    cheer: 'Char-char! Warming up the celebration!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/4.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/4.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/4.png',
    themeColor: '#f97316'
  },
  {
    id: 39,
    pokedexNo: '#039',
    name: 'Jigglypuff',
    category: 'Balloon Pokémon',
    type: 'Fairy',
    cheer: 'Jiggly-puff! Time to shine on the main stage!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/39.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/39.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/39.png',
    themeColor: '#ec4899'
  },
  {
    id: 175,
    pokedexNo: '#175',
    name: 'Togepi',
    category: 'Spike Ball Pokémon',
    type: 'Fairy',
    cheer: 'Togeprrr! Spreading joy, luck, and celebration!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/175.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/175.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/175.png',
    themeColor: '#f43f5e'
  },
  {
    id: 448,
    pokedexNo: '#448',
    name: 'Lucario',
    category: 'Aura Pokémon',
    type: 'Fighting',
    cheer: 'Aura is strong! Strike your legendary battle pose!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/448.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/448.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/448.png',
    themeColor: '#2563eb'
  },
  {
    id: 151,
    pokedexNo: '#151',
    name: 'Mew',
    category: 'New Species Pokémon',
    type: 'Psychic',
    cheer: 'Mewww! Mystical moments frozen in time!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/151.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/151.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/151.png',
    themeColor: '#d946ef'
  },
  {
    id: 54,
    pokedexNo: '#054',
    name: 'Psyduck',
    category: 'Duck Pokémon',
    type: 'Water',
    cheer: 'Psy... duck? Hold that funny pose!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/54.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/54.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/54.png',
    themeColor: '#eab308'
  },
  {
    id: 149,
    pokedexNo: '#149',
    name: 'Dragonite',
    category: 'Dragon Pokémon',
    type: 'Dragon',
    cheer: 'Dragonite wave! Big friendly powerhouse energy!',
    animatedSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/149.gif',
    staticSprite: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/149.png',
    officialArtwork: 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/149.png',
    themeColor: '#f59e0b'
  }
];

export function getPokemonById(id?: number): RealPokemon {
  if (!id) return REAL_POKEMON_LIST[0]; // Default to Pikachu (#25)
  return REAL_POKEMON_LIST.find((p) => p.id === id) || REAL_POKEMON_LIST[0];
}
