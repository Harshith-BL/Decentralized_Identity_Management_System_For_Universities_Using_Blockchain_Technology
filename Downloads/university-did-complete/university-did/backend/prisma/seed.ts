import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import "dotenv/config";

const prisma = new PrismaClient();

async function main() {
  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@university.edu").toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD ?? "Admin@12345";
  await prisma.adminUser.upsert({
    where: { email },
    update: {},
    create: { email, passwordHash: await bcrypt.hash(password, 12), role: "ADMIN" },
  });

  const students = [
    { enrollmentNumber: "EN2021001", fullName: "Asha Verma", email: "asha.verma@student.example.edu", program: "B.Tech Computer Science", department: "CSE", admissionYear: 2021, graduationYear: 2025, cgpa: 8.6 },
    { enrollmentNumber: "EN2021002", fullName: "Rohan Mehta", email: "rohan.mehta@student.example.edu", program: "B.Tech Electronics", department: "ECE", admissionYear: 2021, graduationYear: 2025, cgpa: 7.2 },
    { enrollmentNumber: "EN2022003", fullName: "Meera Iyer", email: "meera.iyer@student.example.edu", program: "B.Tech Information Technology", department: "IT", admissionYear: 2022, graduationYear: null, cgpa: 9.1 },
  ];
  for (const s of students) {
    await prisma.student.upsert({ where: { enrollmentNumber: s.enrollmentNumber }, update: {}, create: s });
  }
  console.log(`Seeded admin (${email}) and ${students.length} demo students.`);
}

main().finally(() => prisma.$disconnect());
