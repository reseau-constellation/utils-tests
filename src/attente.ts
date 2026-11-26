import { isBrowser, isElectronRenderer } from "wherearewe";
import { isNull } from "lodash-es";
import { TypedEmitter } from "tiny-typed-emitter";
import { dossierTempo } from "./dossiers.ts";
import type {InfoRésultat, RésultatRecherche, RetourRecherche, RetourRechercheProfondeur, Oublier, Suivi } from "@constl/interface"

export const dossierTempoPropre = () => {
  if (isBrowser) window.localStorage.clear();
  return dossierTempo();
};

export const que = async (
  f: () => boolean | Promise<boolean>,
  t = 10,
): Promise<void> => {
  return new Promise((compléter, rompre) => {
    const fFinale = async () => {
      try {
        if (await f()) {
          clearTimeout(chrono);
          compléter();
        } else {
          t *= 1.5;
          chrono = setTimeout(fFinale, t);
        }
      } catch (e) {
        clearTimeout(chrono);
        rompre();
      }
    };
    let chrono = setTimeout(fFinale, t);
    fFinale();
  });
};

export const attendreFichierExiste = async ({
  fichier,
  signal,
}: {
  fichier: string;
  signal?: AbortSignal;
}): Promise<boolean> => {
  if (isBrowser || isElectronRenderer) {
    throw new Error("Test non disponible dans le navigateur.");
  }
  const chokidar = await import("chokidar");
  const fs = await import("fs");
  const path = await import("path");

  return new Promise<boolean>((résoudre) => {
    // Arrêter tout de suite si le fichier existe déjà
    if (fs.existsSync(fichier)) résoudre(true);

    // Actions signal
    const lorsqueAvorté = () => {
      fermerEtRésoudre(false);
    };

    // Actions écouteur de fichiers
    const dossier = path.dirname(fichier);
    const écouteur = chokidar.watch(dossier, { awaitWriteFinish: true });
    const fermerÉcouteur = async () => await écouteur.close();

    const lorsquFichierAjouté = () => {
      if (fs.existsSync(fichier)) {
        fermerEtRésoudre(true);
      }
    };

    // Fermeture des écouteurs
    const fermerEtRésoudre = async (statut: boolean) => {
      signal?.removeEventListener("abort", lorsqueAvorté);
      écouteur.off("add", lorsquFichierAjouté);
      await fermerÉcouteur();

      résoudre(statut);
    };

    signal?.addEventListener("abort", lorsqueAvorté);

    écouteur.on("add", lorsquFichierAjouté);
    if (signal?.aborted) fermerEtRésoudre(false);

    if (fs.existsSync(fichier)) fermerEtRésoudre(true);
  });
};

export const attendreFichierModifié = async ({
  fichier,
  condition,
  signal,
}: {
  fichier: string;
  condition?: () => Promise<boolean>;
  signal?: AbortSignal;
}): Promise<boolean> => {
  if (isBrowser || isElectronRenderer) {
    throw new Error("Test non disponible dans le navigateur.");
  }

  await attendreFichierExiste({ fichier, signal });
  const tempsAvant = Date.now();

  const chokidar = await import("chokidar");
  const fs = await import("fs");

  return new Promise<boolean>((résoudre) => {
    // Actions signal
    const lorsqueAvorté = () => {
      fermerEtRésoudre(false);
    };

    // Actions écouteur de fichiers
    const écouteur = chokidar.watch(fichier);
    const fermerÉcouteur = async () => await écouteur.close();
    const lorsqueModifié = async (adresse: string) => {
      if (adresse !== fichier) return;
      await vérifierModifié();
    };

    const fermerEtRésoudre = async (statut: boolean) => {
      clearInterval(intervale);
      signal?.removeEventListener("abort", lorsqueAvorté);
      écouteur.off("change", lorsqueModifié);
      await fermerÉcouteur();

      résoudre(statut);
    };

    const vérifierModifié = async () => {
      try {
        const { mtime } = fs.statSync(fichier);
        const prêt = mtime.getTime() > tempsAvant;

        if (prêt && (!condition || (await condition()))) {
          fermerEtRésoudre(true);
        }
      } catch {
        // Le fichier a été effacé
        await fermerEtRésoudre(false);
      }
    };

    signal?.addEventListener("abort", lorsqueAvorté);

    écouteur.on("change", lorsqueModifié);
    écouteur.on("unlink", lorsqueModifié);

    if (signal?.aborted) fermerEtRésoudre(false);

    // Parfois, on dirait que chokidar ne détecte pas l'événement...
    const intervale = setInterval(vérifierModifié, 1000);
  });
};

export const obtenir = async <T>(
  f: (args: {
    si: (
      f: (x: T | undefined) => boolean | Promise<boolean>,
    ) => (x: T | undefined) => void;
    siDéfini: () => (x: T | undefined) => void;
    siNonDéfini: () => (x: T | undefined) => void;
    siVide: () => (x: T) => void;
    siNul: () => (x: T) => void;
    siPasVide: () => (x: T | undefined) => void;
    siPasNul: () => (x: T) => void;
    siLongueurAuMoins: (n: number) => (x: T | undefined) => void;
    tous: () => (x: T) => void;
  }) => Promise<Oublier>,
): Promise<T> => {
  const événements = new TypedEmitter<{ résolu: (x: T) => void }>();
  let résultat: { val: T } | undefined = undefined;

  const si = (
    fTest: (x: T | undefined) => boolean | Promise<boolean>,
  ): ((x: T | undefined) => void) => {
    return async (x: T | undefined) => {
      const passe = await fTest(x);
      if (passe) {
        événements.emit("résolu", x as T);
        résultat = { val: x as T };
      }
    };
  };

  const siDéfini = (): ((x: T | undefined) => void) => {
    return si((x: T | undefined): x is T => x !== undefined);
  };

  const siNonDéfini = (): ((x: T | undefined) => void) => {
    return si((x: T | undefined) => x === undefined);
  };

  const siVide = (): ((x: T) => void) => {
    return si((x) => {
      if (Array.isArray(x)) return x.length === 0;
      else if (x instanceof Set) return x.size === 0;
      else if (typeof x === "object" && !isNull(x))
        return Object.keys(x).length === 0;
      else return false;
    });
  };
  const siNul = (): ((x: T) => void) => {
    return si((x: T | undefined) => isNull(x));
  };
  const siPasVide = (): ((x: T | undefined) => void) => {
    return si((x) => {
      if (Array.isArray(x)) return x.length > 0;
      else if (x instanceof Set) return x.size > 0;
      else if (typeof x === "object" && !isNull(x))
        return Object.keys(x).length > 0;
      else return false;
    });
  };
  const siPasNul = (): ((x: T) => void) => {
    return si((x: T | undefined) => !isNull(x));
  };

  const siLongueurAuMoins = (n: number): ((x: T | undefined) => void) => {
    return si(
      (x) =>
        !!x &&
        ((Array.isArray(x) && x.length >= n) ||
          (Object.keys(x) && Object.keys(x).length >= n)),
    );
  };

  const tous = (): ((x: T) => void) => {
    return si(() => true);
  };

  const fOublier = await f({
    si,
    siDéfini,
    siNonDéfini,
    siVide,
    siNul,
    siPasVide,
    siPasNul,
    siLongueurAuMoins,
    tous,
  });

  return new Promise<T>((compléter) => {
    if (résultat) {
      const résultatExistant = résultat;
      // On rend la valeur retrouvée même si on a eu une erreur dans la fonction d'oubli.
      fOublier().finally(() => compléter(résultatExistant.val));
    } else {
      événements.once("résolu", async (x) => {
        // On rend la valeur retrouvée même si on a eu une erreur dans la fonction d'oubli.
        await fOublier().finally(() => compléter(x));
      });
    }
  });
};

export type ObtRecherche<T extends InfoRésultat = InfoRésultat> = {
  si(
    f: (x?: RésultatRecherche<T>[]) => boolean | Promise<boolean>,
  ): Promise<RésultatRecherche<T>[]>;
  siDéfini: () => Promise<RésultatRecherche<T>[]>;
  siNonDéfini: () => Promise<RésultatRecherche<T>[]>;
  siVide: () => Promise<RésultatRecherche<T>[]>;
  siNul: () => Promise<RésultatRecherche<T>[]>;
  siPasVide: () => Promise<RésultatRecherche<T>[]>;
  siPasNul: () => Promise<RésultatRecherche<T>[]>;
  siAuMoins: (n: number) => Promise<RésultatRecherche<T>[]>;
  siPasPlusQue: (n: number) => Promise<RésultatRecherche<T>[]>;
  tous: () => Promise<RésultatRecherche<T>[]>;

  n: (n: number) => Promise<void>;
};

export const rechercher = async <T extends InfoRésultat = InfoRésultat>(
  f: (args: { f: Suivi<RésultatRecherche<T>[]> }) => Promise<RetourRecherche>,
): Promise<ObtRecherche<T>> => {
  const événements = new TypedEmitter<{
    trouvé: (x: RésultatRecherche<T>[]) => void;
  }>();

  let val: RésultatRecherche<T>[];
  let déjàÉvalué = false;

  const si = (
    fTest: (
      x: RésultatRecherche<T>[] | undefined,
    ) => boolean | Promise<boolean>,
  ): Promise<RésultatRecherche<T>[]> => {
    return new Promise<RésultatRecherche<T>[]>((compléter) => {
      const fTrouvé = async (x: RésultatRecherche<T>[]) => {
        if (await fTest(x)) {
          événements.off("trouvé", fTrouvé);
          compléter(x);
        }
      };
      événements.on("trouvé", fTrouvé);
      if (déjàÉvalué) fTrouvé(val);
    });
  };

  const siDéfini = (): Promise<RésultatRecherche<T>[]> => {
    return si((x): x is RésultatRecherche<T>[] => x !== undefined);
  };

  const siNonDéfini = (): Promise<RésultatRecherche<T>[]> => {
    return si((x) => x === undefined);
  };

  const siVide = (): Promise<RésultatRecherche<T>[]> => {
    return si((x) => {
      if (Array.isArray(x)) return x.length === 0;
      else if (typeof x === "object" && !isNull(x))
        return Object.keys(x).length === 0;
      else return false;
    });
  };

  const siNul = (): Promise<RésultatRecherche<T>[]> => {
    return si((x) => isNull(x));
  };

  const siPasVide = (): Promise<RésultatRecherche<T>[]> => {
    return si((x) => {
      if (Array.isArray(x)) return x.length > 0;
      else if (typeof x === "object" && !isNull(x))
        return Object.keys(x).length > 0;
      else return false;
    });
  };

  const siPasNul = (): Promise<RésultatRecherche<T>[]> => {
    return si((x) => !isNull(x));
  };

  const siAuMoins = (n: number): Promise<RésultatRecherche<T>[]> => {
    return si((x) => !!x && x.length >= n);
  };

  const siPasPlusQue = (n: number): Promise<RésultatRecherche<T>[]> => {
    return si((x) => !!x && x.length <= n);
  };

  const tous = (): Promise<RésultatRecherche<T>[]> => {
    return si(() => true);
  };

  const { oublier, n: changerN } = await f({
    f: (x) => {
      déjàÉvalué = true;
      val = x;
      événements.emit("trouvé", x);
    },
  });
  after(async () => await oublier());

  return {
    si,
    siDéfini,
    siNonDéfini,
    siVide,
    siNul,
    siPasVide,
    siPasNul,
    tous,
    siAuMoins,
    siPasPlusQue,
    n: changerN,
  };
};

export type ObtRechercheProfondeur<T> = {
  si(f: (x?: T[]) => boolean | Promise<boolean>): Promise<T[]>;
  siDéfini: () => Promise<T[]>;
  siNonDéfini: () => Promise<T[]>;
  siVide: () => Promise<T[]>;
  siNul: () => Promise<T[]>;
  siPasVide: () => Promise<T[]>;
  siPasNul: () => Promise<T[]>;
  siAuMoins: (n: number) => Promise<T[]>;
  siPasPlusQue: (n: number) => Promise<T[]>;
  tous: () => Promise<T[]>;

  p: (p: number) => Promise<void>;
};

export const rechercherProfondeur = async <T>(
  f: (args: { f: Suivi<T[]> }) => Promise<RetourRechercheProfondeur>,
): Promise<ObtRechercheProfondeur<T>> => {
  const événements = new TypedEmitter<{
    trouvé: (x: T[]) => void;
  }>();

  let val: T[];
  let déjàÉvalué = false;

  const si = (
    fTest: (x: T[] | undefined) => boolean | Promise<boolean>,
  ): Promise<T[]> => {
    return new Promise<T[]>((compléter) => {
      const fTrouvé = async (x: T[]) => {
        if (await fTest(x)) {
          événements.off("trouvé", fTrouvé);
          compléter(x);
        }
      };
      if (déjàÉvalué) fTrouvé(val);
      événements.on("trouvé", fTrouvé);
    });
  };

  const siDéfini = (): Promise<T[]> => {
    return si((x): x is T[] => x !== undefined);
  };

  const siNonDéfini = (): Promise<T[]> => {
    return si((x) => x === undefined);
  };

  const siVide = (): Promise<T[]> => {
    return si((x) => {
      if (Array.isArray(x)) return x.length === 0;
      else if (typeof x === "object" && !isNull(x))
        return Object.keys(x).length === 0;
      else return false;
    });
  };

  const siNul = (): Promise<T[]> => {
    return si((x) => isNull(x));
  };

  const siPasVide = (): Promise<T[]> => {
    return si((x) => {
      if (Array.isArray(x)) return x.length > 0;
      else if (typeof x === "object" && !isNull(x))
        return Object.keys(x).length > 0;
      else return false;
    });
  };

  const siPasNul = (): Promise<T[]> => {
    return si((x) => !isNull(x));
  };

  const siAuMoins = (n: number): Promise<T[]> => {
    return si((x) => !!x && x.length >= n);
  };

  const siPasPlusQue = (n: number): Promise<T[]> => {
    return si((x) => !!x && x.length <= n);
  };

  const tous = (): Promise<T[]> => {
    return si(() => true);
  };

  const { oublier, profondeur: changerProfondeur } = await f({
    f: (x) => {
      déjàÉvalué = true;
      val = x;
      événements.emit("trouvé", x);
    },
  });

  after(async () => await oublier());

  return {
    si,
    siDéfini,
    siNonDéfini,
    siVide,
    siNul,
    siPasVide,
    siPasNul,
    tous,
    siAuMoins,
    siPasPlusQue,
    p: changerProfondeur,
  };
};
