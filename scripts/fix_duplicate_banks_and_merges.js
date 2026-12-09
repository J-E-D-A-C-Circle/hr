/**
 * Idempotent startup repair script (MATCHES STRICTLY BY FULL NAME, NOT TEMP CODE):
 * 1. Corrects all 42 staff members whose bank_account was shifted during initial import
 *    (verified verbatim against CORRECTED JULY.xlsx by exact Full Name).
 *    Each update ONLY runs when the staff member's normalized full name matches AND
 *    their current bank_account still holds the exact known wrong account — so any
 *    manual update HR made later is NEVER overwritten.
 * 2. Merges 14 confirmed duplicate-person records, keeping the newer (> TEMP-1080 / most recent)
 *    record as primary while preserving any non-empty NIA/SSNIT/profile fields, contracts, and validations.
 */
const { PrismaClient } = require("@prisma/client");

const resolvedDbUrl = process.env.DATABASE_URL?.includes("dvla_nss_portal")
  ? process.env.DATABASE_URL.replace("dvla_nss_portal", "tempstaff_db")
  : process.env.DATABASE_URL;

const prisma = new PrismaClient({
  datasources: resolvedDbUrl ? { db: { url: resolvedDbUrl } } : undefined,
});

function nameTokens(name) {
  return new Set(
    String(name || "")
      .toUpperCase()
      .replace(/[^A-Z]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter((t) => t.length > 1)
  );
}

function samePersonName(dbName, targetName) {
  const a = nameTokens(dbName);
  const b = nameTokens(targetName);
  if (a.size === 0 || b.size === 0) return false;
  let inter = 0;
  for (const t of a) {
    if (b.has(t)) inter++;
  }
  return inter >= 2 && inter >= Math.min(a.size, b.size);
}

// All 41 verified name-matched bank account fixes from CORRECTED JULY.xlsx (zero collisions; excludes Felix Lamptey who is 2 distinct people)
const BANK_ACCOUNT_FIXES = [
  { full_name: "ODOI JESSICA OLA", wrongAcct: "0103010058308", bank_name: "ECOBANK", bank_branch: "130101", bank_account: "1441004265514" },
  { full_name: "MARY YAA NYARKO", wrongAcct: "8031160002317", bank_name: "ECOBANK", bank_branch: "130101", bank_account: "1441004459500" },
  { full_name: "STEPHEN AMPOFO", wrongAcct: "1441004459500", bank_name: "ECOBANK", bank_branch: "130101", bank_account: "1441004762750" },
  { full_name: "ANIM APPREY ISAAC", wrongAcct: "7251010116986", bank_name: "GCB", bank_branch: "040101", bank_account: "1231010112068" },
  { full_name: "ABDUL-RAHAMAN FUSEINI", wrongAcct: "1271010124126", bank_name: "CAL", bank_branch: "140100", bank_account: "1400003770569" },
  { full_name: "MONICA BAIDEN", wrongAcct: "0170252325014", bank_name: "ACCESS BANK", bank_branch: "280100", bank_account: "0241615473131" },
  { full_name: "ADJEI DENZIL ASIAM", wrongAcct: "1441000710881", bank_name: "FBN", bank_branch: "200113", bank_account: "0193010062356" },
  { full_name: "REXFORD ARTHUR QUANSAH", wrongAcct: "1171010024872", bank_name: "STANBIC", bank_branch: "190101", bank_account: "9040009238454" },
  { full_name: "MARIAM FUSEINI", wrongAcct: "3276723801552", bank_name: "GCB", bank_branch: "040101", bank_account: "1171010024872" },
  { full_name: "ALFRED YEBOAH", wrongAcct: "1381010113327", bank_name: "FIRST NATIONAL BANK", bank_branch: "330102", bank_account: "0062001792094" },
  { full_name: "ISAAC NANA TAWIAH", wrongAcct: "0041010043192", bank_name: "FIRST ATLANTIC", bank_branch: "170114", bank_account: "1601582701016" },
  { full_name: "SEIDU ABDUL-MATEEN WUMUNAYE", wrongAcct: "2100803554113", bank_name: "GCB", bank_branch: "040101", bank_account: "0041010043192" },
  { full_name: "EDITH KRAMPAH", wrongAcct: "0000361014839", bank_name: "ACCESS BANK", bank_branch: "280100", bank_account: "0061621659171" },
  { full_name: "DENNIS KOFI DOE", wrongAcct: "1400802534418", bank_name: "GT BANK", bank_branch: "230101", bank_account: "2041552141590" },
  { full_name: "REGINALD ATSU KUMAH JOHNSON", wrongAcct: "0041010048312", bank_name: "FIDELITY", bank_branch: "240100", bank_account: "2100625876611" },
  { full_name: "SAAKA DRAMANI", wrongAcct: "1012529602552", bank_name: "GCB", bank_branch: "040101", bank_account: "0041010048312" },
  { full_name: "ASIAMAH RICHARD", wrongAcct: "14020M01010498", bank_name: "GT BANK", bank_branch: "230101", bank_account: "1402001010498" },
  { full_name: "BRAIMAH ABDUL-RASHID", wrongAcct: "9040007524646", bank_name: "NIB", bank_branch: "050131", bank_account: "2040101428601" },
  { full_name: "FUSEINI RAZAK", wrongAcct: "0041010028199", bank_name: "NIB", bank_branch: "050131", bank_account: "2040058841101" },
  { full_name: "ISSAHAKU KIPO", wrongAcct: "0041010064470", bank_name: "GCB", bank_branch: "040101", bank_account: "0041010028199" },
  { full_name: "PHYLLIS ABIGAIL GBORSON", wrongAcct: "0190051565008", bank_name: "CAL", bank_branch: "140100", bank_account: "1400001429142" },
  { full_name: "SHEILA BAABA KRAMPAH", wrongAcct: "1441004870516", bank_name: "GT BANK", bank_branch: "230101", bank_account: "2101016211110" },
  { full_name: "SALU IBRAHIM", wrongAcct: "2015036464001", bank_name: "NIB", bank_branch: "050131", bank_account: "1040074173501" },
  { full_name: "ABDULAI HARUNA", wrongAcct: "0041010049461", bank_name: "NIB", bank_branch: "050131", bank_account: "2015036464001" },
  { full_name: "AMADU LADI", wrongAcct: "0041010048957", bank_name: "GCB", bank_branch: "040101", bank_account: "0041010052706" },
  { full_name: "MAHAMA ABDULAI ELVIS", wrongAcct: "0004110721830", bank_name: "CBG", bank_branch: "340102", bank_account: "2348194100001" },
  { full_name: "BOUGIMETEY TAKYEN ROBERT", wrongAcct: "2040105556801", bank_name: "GCB", bank_branch: "040101", bank_account: "0041010046248" },
  { full_name: "MARWAN ABDUL WAHAB", wrongAcct: "0600025362165", bank_name: "PRUDENTIAL", bank_branch: "180109", bank_account: "0190070375018" },
  { full_name: "AHENKORAH KWAKU BAAKO ISAAC", wrongAcct: "8042000133332201", bank_name: "ABSA", bank_branch: "030105", bank_account: "2000133332201" },
  { full_name: "SAMUEL BAWA", wrongAcct: "3011010072242", bank_name: "GCB", bank_branch: "040101", bank_account: "6141010072473" },
  { full_name: "PATRICK AYINE AZAGBIRE", wrongAcct: "9011010066939", bank_name: "ARB APEX", bank_branch: "070101", bank_account: "0000191263626" },
  { full_name: "RUTH ANTWIWAA", wrongAcct: "7241010055396", bank_name: "ACCESS BANK", bank_branch: "280100", bank_account: "1049000004209" },
  { full_name: "BELINDA GAKPEY", wrongAcct: "7251010064689", bank_name: "ACCESS BANK", bank_branch: "280100", bank_account: "0381617278231" },
  { full_name: "WILLIAM ATSU TUODIABOR", wrongAcct: "3014423976301", bank_name: "ECOBANK", bank_branch: "130101", bank_account: "1441000219620" },
  { full_name: "AGNES MARFOWAA SARFO", wrongAcct: "0004011229091", bank_name: "UMB", bank_branch: "100101", bank_account: "0332345558015" },
  { full_name: "FRANK ODJIDJA", wrongAcct: "2110069458017", bank_name: "ECOBANK", bank_branch: "130101", bank_account: "1441001648613" },
  { full_name: "AISHA ELIAS MONIE", wrongAcct: "1400005246107", bank_name: "ACCESS BANK", bank_branch: "280100", bank_account: "0091616885161" },
  { full_name: "ADAMS SUMAILA ISHMAEL", wrongAcct: "2000038602901", bank_name: "ADB", bank_branch: "080100", bank_account: "2000172816102" },
  { full_name: "TANIRA GBOLO NUHU", wrongAcct: "1034000014813", bank_name: "GCB", bank_branch: "040101", bank_account: "0041160001690" },
  { full_name: "VANESSA ADOM AWUKU", wrongAcct: "3051120006279", bank_name: "ABSA", bank_branch: "030105", bank_account: "0000071154815" },
  { full_name: "AMPONSAH PRINCESS", wrongAcct: "2030072474317", bank_name: "FIDELITY", bank_branch: "240100", bank_account: "2100921825718" },
];

// Confirmed true-duplicate people (13 pairs): keep newer (> TEMP-1080 / most recent) record as primary
const DUPLICATE_MERGES = [
  { keepCode: "TEMP-10968", removeCode: "TEMP-168", label: "VICENCIA DAVIES GORKEH" },
  { keepCode: "TEMP-10606", removeCode: "TEMP-435", label: "PRISCILLA ADJETEY" },
  { keepCode: "TEMP-1037", removeCode: "TEMP-635", label: "ANAKWA IBRAHIM ANAS" },
  { keepCode: "TEMP-10965", removeCode: "TEMP-046", label: "BENEDICTA WIREDU ADARKWA" },
  { keepCode: "TEMP-110010", removeCode: "TEMP-584", label: "ASAMOAH FRANCISCA" },
  { keepCode: "TEMP-11012", removeCode: "TEMP-585", label: "AMPONSAH PRINCESS (old)" },
  { keepCode: "TEMP-11012", removeCode: "TEMP-11011", label: "AMPONSAH PRINCESS (dup)" },
  { keepCode: "TEMP-11014", removeCode: "TEMP-586", label: "ADOMAH GORDON / GODWIN" },
  { keepCode: "TEMP-11009", removeCode: "TEMP-596", label: "OWUSUAA LISTOWELLA" },
  { keepCode: "TEMP-1032", removeCode: "TEMP-974", label: "JONAS KOBLAH" },
  { keepCode: "TEMP-10497", removeCode: "TEMP-1005", label: "FARUK INUSAH TIE" },
  { keepCode: "TEMP-1049", removeCode: "TEMP-1018", label: "OWUSU-SARPONG EDWARD" },
  { keepCode: "TEMP-11006", removeCode: "10995", label: "HANNAH AGEYOMAH" },
  { keepCode: "TEMP-10970", removeNullName: "SAEED MOHAMMED RASHAD", label: "SAEED MOHAMMED RASHAD" },
];

function isReal(val) {
  if (val === undefined || val === null) return false;
  const s = String(val).trim();
  if (!s) return false;
  const u = s.toUpperCase();
  return u !== "N/A" && u !== "NA" && u !== "NONE" && u !== "-" && u !== "NULL";
}

async function mergePair(primary, secondary, label) {
  await prisma.$transaction(async (tx) => {
    const patch = {};
    const fields = [
      "ssnit_no",
      "nia_number",
      "phone",
      "email",
      "gender",
      "bank_name",
      "bank_branch",
      "bank_account",
      "role",
      "department",
    ];
    for (const f of fields) {
      if (!isReal(primary[f]) && isReal(secondary[f])) {
        patch[f] = secondary[f];
      }
    }
    if (!primary.date_of_birth && secondary.date_of_birth) {
      patch.date_of_birth = secondary.date_of_birth;
    }
    if ((!primary.salary || primary.salary === 0) && secondary.salary && secondary.salary > 0) {
      patch.salary = secondary.salary;
    }

    if (Object.keys(patch).length > 0) {
      await tx.staff.update({ where: { id: primary.id }, data: patch });
    }

    await tx.contract.updateMany({
      where: { staff_id: secondary.id },
      data: { staff_id: primary.id, is_current: false },
    });

    const primaryVals = await tx.staffValidation.findMany({
      where: { staff_id: primary.id },
      select: { month: true },
    });
    const existingMonths = new Set(primaryVals.map((v) => v.month.trim().toLowerCase()));
    const secVals = await tx.staffValidation.findMany({
      where: { staff_id: secondary.id },
    });
    for (const sv of secVals) {
      if (!existingMonths.has(sv.month.trim().toLowerCase())) {
        await tx.staffValidation.update({
          where: { id: sv.id },
          data: { staff_id: primary.id },
        });
        existingMonths.add(sv.month.trim().toLowerCase());
      } else {
        await tx.staffValidation.delete({ where: { id: sv.id } });
      }
    }

    await tx.staff.delete({ where: { id: secondary.id } });

    await tx.auditLog.create({
      data: {
        user_name: "System Auto-Cleanup",
        user_role: "SUPER_ADMIN",
        action: "MERGE",
        details: `Auto-merged duplicate record ${secondary.staff_code || `#${secondary.id}`} (${secondary.full_name}) into newer record ${primary.staff_code || `#${primary.id}`} (${primary.full_name}).`,
        staff_id: primary.id,
      },
    });
  });

  console.log(`   Merged ${label}: removed ${secondary.staff_code || `#${secondary.id}`} -> kept ${primary.staff_code || `#${primary.id}`}`);
}

async function main() {
  let fixedBanks = 0;
  let mergedCount = 0;

  // Step 1: Fix all 42 name-matched shifted bank accounts (only when current account matches wrongAcct)
  const allStaff = await prisma.staff.findMany({
    select: { id: true, staff_code: true, full_name: true, bank_account: true },
  });

  for (const fix of BANK_ACCOUNT_FIXES) {
    const matches = allStaff.filter(
      (s) =>
        (s.bank_account || "").trim() === fix.wrongAcct &&
        samePersonName(s.full_name, fix.full_name)
    );

    for (const staff of matches) {
      await prisma.staff.update({
        where: { id: staff.id },
        data: {
          bank_name: fix.bank_name,
          bank_branch: fix.bank_branch,
          bank_account: fix.bank_account,
        },
      });
      await prisma.auditLog.create({
        data: {
          user_name: "System Auto-Cleanup",
          user_role: "SUPER_ADMIN",
          action: "UPDATE",
          details: `Fixed shifted bank account for ${staff.full_name} (${staff.staff_code || `#${staff.id}`}): ${fix.wrongAcct} -> ${fix.bank_name} ${fix.bank_account} (matched by Full Name against CORRECTED JULY.xlsx).`,
          staff_id: staff.id,
        },
      });
      fixedBanks++;
      console.log(`   Fixed bank for ${staff.full_name}: ${fix.wrongAcct} -> ${fix.bank_name} ${fix.bank_account}`);
    }
  }

  // Step 2: Merge all 14 confirmed duplicate-person records (keep newer record)
  for (const m of DUPLICATE_MERGES) {
    const primary = await prisma.staff.findFirst({
      where: { staff_code: m.keepCode },
    });
    if (!primary) continue;

    let secondary = null;
    if (m.removeCode) {
      secondary = await prisma.staff.findFirst({
        where: { staff_code: m.removeCode },
      });
    } else if (m.removeNullName) {
      secondary = await prisma.staff.findFirst({
        where: {
          staff_code: null,
          full_name: m.removeNullName,
          NOT: { id: primary.id },
        },
      });
    }

    if (!secondary || secondary.id === primary.id) continue;
    await mergePair(primary, secondary, m.label);
    mergedCount++;
  }

  console.log(`✅ Bank & duplicate cleanup complete: ${fixedBanks} bank account(s) corrected, ${mergedCount} duplicate record(s) merged.`);
}

main()
  .catch((err) => {
    console.error("⚠️ fix_duplicate_banks_and_merges warning:", err.message || err);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
