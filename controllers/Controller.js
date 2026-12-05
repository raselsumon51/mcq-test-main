const express = require('express');
const app = express();
const {connectToDB}  = require("../connection/db");
const { ObjectId } = require('mongodb');
const path = require('path');
const fs = require('fs');
const xlsx = require('xlsx');
const e = require('express');
const { isValidObjectId, isValidNumber, isValidInteger, isNonEmptyString, normalizeAnswer } = require('../utils/validators');
// const { console } = require('inspector');

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Builds a per-question view combining each question with the correct answer
// and (if available) the user's selected answer — used by the answer-review
// page and the subject-wise-marks page.
function buildAnswerBreakdown(questions, answerDoc) {
  if (!Array.isArray(questions) || questions.length === 0) return [];

  const selectedMap = new Map();
  if (answerDoc && Array.isArray(answerDoc.userAnswers)) {
    answerDoc.userAnswers.forEach(a => selectedMap.set(String(a.questionId), a.selectedAnswer));
  }

  return questions.map((q, idx) => {
    const correctKey = normalizeAnswer(q.correctAnswer);
    const qKey = String((q.number || (idx + 1)) - 1);
    const rawSelected = selectedMap.get(qKey);
    const selectedKey = rawSelected !== undefined ? normalizeAnswer(rawSelected) : null;
    return {
      number: q.number || (idx + 1),
      text: q.text,
      options: q.options,
      correctKey,
      selectedKey,
      isCorrect: selectedKey !== null && selectedKey === correctKey,
      isSkipped: selectedKey === null,
      explanation: q.explanation || '',
    };
  });
}

// Fisher-Yates shuffle (mutates and returns the given array).
function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Applies a student's custom session choices (from the setup screen) to the
// full question list for an exam: which questions to include (all / a random
// count / a number range) and what order to display them in (serial/random).
// Always defensive against bad/out-of-range query values — falls back to
// sane defaults rather than erroring, since these come straight from the URL.
function selectQuestions(allQuestions, query) {
  const total = allQuestions.length;
  const selection = (query.selection === 'random' || query.selection === 'range') ? query.selection : 'all';
  let pool;

  if (selection === 'random') {
    let count = parseInt(query.count, 10);
    if (!Number.isFinite(count) || count <= 0) count = total;
    count = Math.min(count, total);
    pool = shuffleArray([...allQuestions]).slice(0, count).sort((a, b) => a.number - b.number);
  } else if (selection === 'range') {
    let start = parseInt(query.rangeStart, 10);
    let end = parseInt(query.rangeEnd, 10);
    if (!Number.isFinite(start) || start < 1) start = 1;
    if (!Number.isFinite(end) || end > total) end = total;
    if (end < start) { const t = start; start = end; end = t; }
    pool = allQuestions.filter(q => q.number >= start && q.number <= end);
  } else {
    pool = [...allQuestions];
  }

  const order = query.order === 'random' ? 'random' : 'serial';
  if (order === 'random') pool = shuffleArray([...pool]);

  return pool;
}

// A valid positive-integer duration from query params, or null if not given/invalid.
function parseDurationOverride(value) {
  const n = parseInt(value, 10);
  return (Number.isFinite(n) && n > 0) ? n : null;
}

// Home route
exports.homeController = (req, res) => {
    res.render('home/registration', {
        layout: false,
    });
};

// Example usage in index route
exports.submitHomeForm = async (req, res) => {
    const {email, password} = req.body;
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!isNonEmptyString(email) || !emailPattern.test(email.trim())) {
        return res.status(400).render('home/registration', {
            layout: false,
            error: 'সঠিক একটি ইমেইল দিন।',
            email: email || '',
        });
    }
    if (!isNonEmptyString(password) || password.length < 4) {
        return res.status(400).render('home/registration', {
            layout: false,
            error: 'পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।',
            email: email || '',
        });
    }

    try {
        const db = await connectToDB(); // Get the db instance
        const collection = db.collection("user_auth");
        const user = await collection.findOne({ email: email.trim() });

       if(!user){
            await collection.insertOne({
                email: email.trim(),
                password,
                role:"student"
            });
             res.redirect("/login")
       }
       else{
        res.status(409).render('home/registration', {
            layout: false,
            error: 'এই ইমেইল দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট আছে। লগইন করুন।',
            email: email.trim(),
        });
       }

    } catch (err) {
        console.error('Error inserting data:', err);
        res.status(500).render('home/registration', {
            layout: false,
            error: 'কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।',
            email: email || '',
        });
    }
};



// Home route
exports.loginController = (req, res) => {
        res.render('home/login', {
          layout: false,
        }); 
};

// 

// Home route
exports.submitloginForm = async (req, res) => {
    const { email, password } = req.body;

    if (!isNonEmptyString(email) || !isNonEmptyString(password)) {
        return res.status(400).render('home/login', {
            layout: false,
            error: 'ইমেইল ও পাসওয়ার্ড দিন।',
            email: email || '',
        });
    }

    try {
        const db = await connectToDB(); // Connect to the database
        const collection = db.collection('user_auth'); // Specify the collection

        // Fetch the user document matching the provided email and password
        const user = await collection.findOne({ email: email.trim(), password });

        if (!user) {
            return res.status(401).render('home/login', {
                layout: false,
                error: 'ভুল ইমেইল বা পাসওয়ার্ড।',
                email: email.trim(),
            });
        }

        req.session.email = user.email;
        req.session.userId = user._id;
        req.session.role = user.role;

        res.redirect("/");

    } catch (err) {
        console.error('Error fetching user:', err);
        res.status(500).render('home/login', {
            layout: false,
            error: 'কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।',
            email: email || '',
        });
    }
};


exports.dashboardController = (req, res) => {
    const user = req.session.userId;
    const email = req.session.email;
    const role = req.session.role;
     if (user) {
            res.render('home/welcome', {
                layout: './layouts/admin',
                email,
                role
            });
        } else {
            res.status(404).render('error', { layout: false, statusCode: 404, title: 'ব্যবহারকারী পাওয়া যায়নি', message: 'অনুগ্রহ করে আবার লগইন করুন।' });
    }
};



exports.logoutController = (req, res) => {
    req.session.destroy((err) => {
        if (err) {
          console.error('Error logging out:', err);
          return res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'লগআউট করা যায়নি।' });
        }
        res.redirect("/login"); // Redirect to the login page
      });
};


exports.addQuestionController = (req, res) => {
    res.render('home/addExam', {
        layout: false,
    });
};

  

exports.addExamController = async (req, res) => {
    const { subjectName, examName, numberOfQuestions, examDuration, marksPerQuestion, negativeMarks } = req.body;

    const values = { subjectName, examName, numberOfQuestions, examDuration, marksPerQuestion, negativeMarks };

    let error = null;
    if (!isNonEmptyString(subjectName)) {
        error = 'বিষয়ের নাম দিন।';
    } else if (!isNonEmptyString(examName)) {
        error = 'পরীক্ষার নাম দিন।';
    } else if (!isValidInteger(numberOfQuestions) || Number(numberOfQuestions) <= 0) {
        error = 'প্রশ্নের সংখ্যা একটি সঠিক পূর্ণসংখ্যা হতে হবে।';
    } else if (!isValidInteger(examDuration) || Number(examDuration) <= 0) {
        error = 'পরীক্ষার সময়সীমা একটি সঠিক পূর্ণসংখ্যা (মিনিট) হতে হবে।';
    } else if (!isValidNumber(marksPerQuestion) || Number(marksPerQuestion) < 0) {
        error = 'প্রতি প্রশ্নের নম্বর একটি সঠিক সংখ্যা হতে হবে।';
    } else if (!isValidNumber(negativeMarks)) {
        error = 'নেগেটিভ মার্কিং একটি সঠিক সংখ্যা হতে হবে।';
    }

    if (error) {
        return res.status(400).render('home/addExam', { layout: false, error, values });
    }

    try {
        const db = await connectToDB(); // Connect to the database
        const collection = db.collection("exams"); // Assuming a collection called "exams"

        // Prepare the document to insert
        const examDetails = {
            subjectName: subjectName.trim(),
            examName: examName.trim(),
            numberOfQuestions: parseInt(numberOfQuestions, 10),       // Ensure it's stored as number
            examDuration: parseInt(examDuration, 10),                 // Duration in minutes
            marksPerQuestion: parseFloat(marksPerQuestion),       // Marks per question (any decimal)
            negativeMarks: parseFloat(negativeMarks),             // Negative marks per question (any decimal)
            createdAt: new Date(),                                 // Track creation time
        };

        // Insert the exam details into the collection
        const result = await collection.insertOne(examDetails);

        // Redirect or send success message
        if (result.acknowledged) {
            res.redirect("/dashboard"); // Redirect after success
        } else {
            res.status(500).render('home/addExam', { layout: false, error: 'পরীক্ষাটি সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।', values });
        }

    } catch (error) {
        console.error("Error inserting exam data:", error);
        res.status(500).render('home/addExam', { layout: false, error: 'কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।', values });
    }
};



exports.getEditExamController = async (req, res) => {
  try {
    const examId = req.params.examId;
    if (!isValidObjectId(examId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
    }
    const db = await connectToDB();
    const exam = await db.collection('exams').findOne({ _id: new ObjectId(examId) });
    if (!exam) {
      return res.status(404).render('error', { layout: false, statusCode: 404, title: 'পরীক্ষা পাওয়া যায়নি', message: 'এই পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
    }
    res.render('home/editExam', {
      layout: './layouts/admin',
      exam,
    });
  } catch (error) {
    console.error('Error loading exam for edit:', error);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'পরীক্ষাটি লোড করা যায়নি।' });
  }
};

exports.postEditExamController = async (req, res) => {
  try {
    const examId = req.params.examId;
    const { subjectName, examName, examDuration, marksPerQuestion, negativeMarks } = req.body;

    if (!isValidObjectId(examId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
    }

    const db = await connectToDB();
    const exam = await db.collection('exams').findOne({ _id: new ObjectId(examId) });
    if (!exam) {
      return res.status(404).render('error', { layout: false, statusCode: 404, title: 'পরীক্ষা পাওয়া যায়নি', message: 'এই পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
    }

    const values = { ...exam, subjectName, examName, examDuration, marksPerQuestion, negativeMarks };

    let error = null;
    if (!isNonEmptyString(subjectName)) {
        error = 'বিষয়ের নাম দিন।';
    } else if (!isNonEmptyString(examName)) {
        error = 'পরীক্ষার নাম দিন।';
    } else if (!isValidInteger(examDuration) || Number(examDuration) <= 0) {
        error = 'পরীক্ষার সময়সীমা একটি সঠিক পূর্ণসংখ্যা (মিনিট) হতে হবে।';
    } else if (!isValidNumber(marksPerQuestion) || Number(marksPerQuestion) < 0) {
        error = 'প্রতি প্রশ্নের নম্বর একটি সঠিক সংখ্যা হতে হবে।';
    } else if (!isValidNumber(negativeMarks)) {
        error = 'নেগেটিভ মার্কিং একটি সঠিক সংখ্যা হতে হবে।';
    }

    if (error) {
      return res.status(400).render('home/editExam', { layout: './layouts/admin', error, exam: { ...exam, ...values, _id: exam._id } });
    }

    await db.collection('exams').updateOne(
      { _id: new ObjectId(examId) },
      {
        $set: {
          subjectName: subjectName.trim(),
          examName: examName.trim(),
          examDuration: parseInt(examDuration, 10),
          marksPerQuestion: parseFloat(marksPerQuestion),
          negativeMarks: parseFloat(negativeMarks),
        },
      }
    );

    res.redirect('/start-an-exam');
  } catch (error) {
    console.error('Error updating exam:', error);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'পরীক্ষাটি আপডেট করা যায়নি।' });
  }
};


exports.getExamsController = async (req, res) => {
    try {
        const db = await connectToDB(); // Connect to the database
        const collection = db.collection("exams"); // Assuming a collection called "exams"
        const exams = await collection.find().toArray();
        res.render('home/exams', {
            layout: false,
            exams
        });    
    } catch (error) {
      console.error("Error fetching exams:", error);
      res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'পরীক্ষাগুলো লোড করা যায়নি।' });
    }
  };


  exports.questionsController = async (req, res) => {
    try {
      const examId = req.params.examId;
      const numOfQuestions = req.params.numOfQuestions;

      if (!isValidObjectId(examId)) {
        return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
      }
      if (!isValidInteger(numOfQuestions) || Number(numOfQuestions) <= 0) {
        return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল সংখ্যা', message: 'প্রশ্নের সংখ্যাটি সঠিক নয়।' });
      }

      res.render('home/questions', {
          layout: './layouts/admin',
          examId,
          numOfQuestions: Number(numOfQuestions)
      });
    } catch (error) {
      console.error('Error loading questions form:', error);
      res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'পৃষ্ঠাটি লোড করা যায়নি।' });
    }
  };


exports.questionSubmitController = async (req, res) => {
  try {
    const { examId, questions } = req.body; // Get the examId and questions from the form submission

    if (!isValidObjectId(examId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
    }
    if (!questions || typeof questions !== 'object') {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'কোনো প্রশ্ন পাওয়া যায়নি', message: 'অন্তত একটি প্রশ্ন পূরণ করুন।' });
    }

    const formattedExamId = new ObjectId(examId);
    const questionList = Array.isArray(questions) ? questions : Object.values(questions);

    const formattedQuestions = questionList.map((question, index) => {
      return {
        number: index + 1, // Add question number, starting from 1
        text: question.text,
        options: {
          a: question.option_a,
          b: question.option_b,
          c: question.option_c,
          d: question.option_d
        },
        correctAnswer: normalizeAnswer(question.answer), // The selected answer(s)
        explanation: isNonEmptyString(question.explanation) ? question.explanation.trim() : ''
      };
    });

    const incomplete = formattedQuestions.some(q =>
      !isNonEmptyString(q.text) || !isNonEmptyString(q.options.a) || !isNonEmptyString(q.options.b) ||
      !isNonEmptyString(q.options.c) || !isNonEmptyString(q.options.d) || !isNonEmptyString(q.correctAnswer)
    );
    if (incomplete) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'প্রশ্ন অসম্পূর্ণ', message: 'প্রতিটি প্রশ্নের টেক্সট, চারটি অপশন এবং একটি সঠিক উত্তর অবশ্যই দিতে হবে।' });
    }

    const db = await connectToDB();
    await db.collection('questions').insertOne({ examId: formattedExamId, questions: formattedQuestions });
    await db.collection('exams').updateOne(
      { _id: formattedExamId },
      { $set: { numberOfQuestions: formattedQuestions.length } }
    );

    res.redirect(`/exam/${examId}/manage-questions`);
  } catch (err) {
    console.error('Error saving questions:', err);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'প্রশ্নগুলো সংরক্ষণ করা যায়নি।' });
  }
};


exports.getQuestionController = async (req, res) => {
  try {
    const examId = req.params.examId;
    if (!isValidObjectId(examId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
    }
    const db = await connectToDB();
    const data = await db.collection('exams').aggregate([
      {
        $match: { _id: new ObjectId(examId) } // Match the specific exam ID
      },
      {
        $lookup: {
          from: 'questions',      // The collection to join (questions)
          localField: '_id',    // The field from 'exams' collection
          foreignField: 'examId',  // The field in 'questions' collection (examId)
          as: 'questions'          // Store the joined data in 'questions'
        }
      }
    ]).toArray();

    if (data.length === 0) {
      return res.status(404).render('error', { layout: false, statusCode: 404, title: 'পরীক্ষা পাওয়া যায়নি', message: 'এই পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
    }

    const exam = data[0];
    // Apply the student's custom session choices (all/random/range + serial/random
    // order), if the setup screen was used to get here. With no query params this
    // is a no-op and behaves exactly as before (full exam, admin's default duration).
    if (exam.questions && exam.questions[0] && Array.isArray(exam.questions[0].questions)) {
      exam.questions[0].questions = selectQuestions(exam.questions[0].questions, req.query);
    }
    const durationOverride = parseDurationOverride(req.query.duration);
    if (durationOverride) {
      exam.examDuration = durationOverride;
    }

    res.render('home/examQuestion', {
      layout: false,
       data,
       examId 
    });
    
  } catch (err) {
    console.error('Error fetching data:', err);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'পরীক্ষাটি লোড করা যায়নি।' });
  }
};




exports.deleteExamController = async (req, res) => {
  try {
    const examId = req.params.examId;
    if (!isValidObjectId(examId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
    }
    const db = await connectToDB();
    const examObjectId = new ObjectId(examId);

    const result = await db.collection('exams').deleteOne({ _id: examObjectId });
    // Related documents are keyed by the `examId` field, not `_id` — match on that.
    await db.collection('questions').deleteMany({ examId: examObjectId });
    await db.collection('results').deleteMany({ examId: examObjectId });

    if (result.deletedCount === 0) {
      return res.status(404).render('error', { layout: false, statusCode: 404, title: 'পরীক্ষা পাওয়া যায়নি', message: 'এই পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
    }

    res.redirect('/start-an-exam'); 
  } catch (err) {
    console.error('Error deleting exam:', err);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'পরীক্ষাটি মুছে ফেলা যায়নি।' });
  }
};




exports.submitAnsController = async (req, res) => {
  try {
    const { examId, includedQuestions, ...answers } = req.body;

    if (!isValidObjectId(examId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
    }

    const userAnswers = Object.keys(answers).map(key => {
      const [questionSetIndex, questionIndex] = key.split('_').slice(1, 3);
      return {
        questionId: questionIndex,
        selectedAnswer: answers[key]
      };
    });

    // If this was a custom session (from the setup screen), remember exactly
    // which original question numbers were shown, so the result page grades
    // and counts "skipped" only within that subset rather than the full exam.
    const includedList = (includedQuestions || '')
      .split(',')
      .map(n => parseInt(n, 10))
      .filter(n => Number.isFinite(n));

    const formattedExamId = new ObjectId(examId);
    const userId = req.session.userId;

    const db = await connectToDB();
    const answersCollection = db.collection('user_answers');

    const answerDoc = { userAnswers, submittedAt: new Date() };
    if (includedList.length > 0) {
      answerDoc.includedQuestions = includedList;
    }

    if (userId && isValidObjectId(userId)) {
      // Logged in — keep only the latest submission per user per exam, so a
      // retake overwrites the previous one instead of piling up.
      await answersCollection.updateOne(
        { examId: formattedExamId, userId: new ObjectId(userId) },
        { $set: answerDoc },
        { upsert: true }
      );
    } else {
      // Guest — no stable identity to key on. Clear any previous guest
      // submission for this exam first so a retake doesn't double up / mix
      // answers together when the result is computed just after this.
      await answersCollection.deleteMany({ examId: formattedExamId, userId: { $exists: false } });
      await answersCollection.insertOne({ examId: formattedExamId, ...answerDoc });
    }

    // Redirect to a thank you page
    res.redirect(`/result?examId=${examId}`);
  } catch (error) {
    console.error('Error saving answers:', error);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'উত্তরগুলো জমা দেওয়া যায়নি।' });
  }
};


exports.startAnExamController = async (req, res) => {
  try {
    const db = await connectToDB(); // Connect to the database
    // console.log(db);
    const collection = db.collection("exams"); // Access the "exams" collection
    const exams = await collection.find().toArray(); // Retrieve all exams

    // Render the exam list page
    res.render('home/examList', {
      layout: false,
      exams
    });

  } catch (error) {
    console.error("Error fetching exams:", error);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'পরীক্ষার তালিকা লোড করা যায়নি।' });
  }
};


// Pre-session setup screen where a student chooses the exam duration, how many
// / which questions to include (all, a random count, or a number range), and
// whether to see them in serial or random order — for both exam and practice mode.
exports.examSetupController = async (req, res) => {
  try {
    const examId = req.params.examId;
    const mode = req.params.mode === 'practice' ? 'practice' : 'exam';

    if (!isValidObjectId(examId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
    }

    const db = await connectToDB();
    const exam = await db.collection('exams').findOne({ _id: new ObjectId(examId) });
    if (!exam) {
      return res.status(404).render('error', { layout: false, statusCode: 404, title: 'পরীক্ষা পাওয়া যায়নি', message: 'এই পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
    }

    const questionsDoc = await db.collection('questions').findOne({ examId: new ObjectId(examId) });
    const totalQuestions = questionsDoc ? questionsDoc.questions.length : 0;

    res.render('home/examSetup', {
      layout: false,
      exam,
      examId,
      mode,
      totalQuestions,
    });
  } catch (error) {
    console.error('Error loading exam setup:', error);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'সেটআপ পৃষ্ঠাটি লোড করা যায়নি।' });
  }
};


// resultController
exports.resultController = async (req, res) => {
  try {
    const userId  = req.session.userId;
    const examId = req.query.examId;

    if (!isValidObjectId(examId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
    }

    const formattedExamId = new ObjectId(examId);
    const db = await connectToDB();

    // Pull the exam's marking scheme so negative marking actually applies
    const examDoc = await db.collection('exams').findOne({ _id: formattedExamId });
    const marksPerQuestion = (examDoc && typeof examDoc.marksPerQuestion === 'number') ? examDoc.marksPerQuestion : 1;
    const negativeMarks = (examDoc && typeof examDoc.negativeMarks === 'number') ? examDoc.negativeMarks : 0;

    // Only join this user's own submitted answers for this exam — matching by
    // examId alone (the old behavior) would mix in every other user's answers
    // for the same exam into one score calculation.
    const answerMatchStage = { $expr: { $eq: ['$examId', '$$qExamId'] } };
    if (userId && isValidObjectId(userId)) {
      answerMatchStage.userId = new ObjectId(userId);
    } else {
      answerMatchStage.userId = { $exists: false };
    }

    const results = await db.collection('questions').aggregate([
      {
        $match: { examId: formattedExamId }  // Match the specific examId in questions collection
      },
      {
        $lookup: {
          from: 'user_answers',             // Join with the 'user_answers' collection
          let: { qExamId: '$examId' },
          pipeline: [ { $match: answerMatchStage } ],
          as: 'userAnswers'                 // Store the result in 'userAnswers' array
        }
      }
    ]).toArray();

    if (results.length === 0) {
      return res.status(404).render('error', { layout: false, statusCode: 404, title: 'কোনো প্রশ্ন পাওয়া যায়নি', message: 'এই পরীক্ষার জন্য কোনো প্রশ্ন যোগ করা হয়নি।' });
    }

    // If this was a custom session (setup screen chose a random subset or a
    // number range), only that subset counts toward totals/skipped — not the
    // full question bank.
    const matchedAnswerDoc = results[0].userAnswers && results[0].userAnswers[0];
    const includedNumbers = (matchedAnswerDoc && Array.isArray(matchedAnswerDoc.includedQuestions) && matchedAnswerDoc.includedQuestions.length > 0)
      ? new Set(matchedAnswerDoc.includedQuestions)
      : null;
    const questionsInScope = includedNumbers
      ? results[0].questions.filter(q => includedNumbers.has(q.number))
      : results[0].questions;

    let score  = 0;
    let wrong = 0;
    let skipped = 0;
    results.forEach(result => {
      result.questions.forEach(question => {
        if (includedNumbers && !includedNumbers.has(question.number)) return; // outside this custom session's selection
        result.userAnswers.forEach(userAnswer => {
          userAnswer.userAnswers.forEach(answer=>{
            if(question.number-1 == answer.questionId && normalizeAnswer(question.correctAnswer)==normalizeAnswer(answer.selectedAnswer)){
              score = score +1;
            }
            else if(question.number-1 == answer.questionId && normalizeAnswer(question.correctAnswer)!=normalizeAnswer(answer.selectedAnswer)){
              wrong = wrong +1;
            } 
          })
        });
      })
    });

    skipped = questionsInScope.length - (score + wrong);

    // Negative marking applied here: each wrong answer costs `negativeMarks` (already
    // stored as a negative number by the admin, e.g. -0.25 per question).
    const obtainedMarks = parseFloat((score * marksPerQuestion + wrong * negativeMarks).toFixed(2));
    const maxMarks = parseFloat((questionsInScope.length * marksPerQuestion).toFixed(2));

    if (userId && isValidObjectId(userId)) {
      const formattedUserId = new ObjectId(userId);
      const resultData = {
        userId: formattedUserId,
        examId: formattedExamId,
        totalQuestions: questionsInScope.length,
        score, wrong, skipped,
        marksPerQuestion,
        negativeMarks,
        obtainedMarks,
        maxMarks,
      };
      await db.collection('results').insertOne(resultData);
      // Note: the user's user_answers doc is deliberately left in place here
      // (it was upserted in submitAnsController) so it can be shown later on
      // the correct-answer review page and the subject-wise-marks page.
    } else {
      // Guest attempt — nothing persists to `results`; the transient answer
      // doc for this exam is no longer needed now that scoring is done.
      await db.collection('user_answers').deleteMany({ examId: formattedExamId, userId: { $exists: false } });
    }

    res.render('home/result', {
      layout:'./layouts/admin',
      score,
      examId,
      userId,
      totalQuestions: questionsInScope.length,
      wrong,
      skipped,
      marksPerQuestion,
      negativeMarks,
      obtainedMarks,
      maxMarks,
    });
  } catch (error) {
    console.error('Error computing result:', error);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'ফলাফল হিসাব করা যায়নি।' });
  }
};




exports.correctAnswerController = async (req, res) => {
      try {
        const examId = req.params.examId;
        if (!isValidObjectId(examId)) {
          return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
        }
        const db = await connectToDB();
        const data = await db.collection('exams').aggregate([
          {
            $match: { _id: new ObjectId(examId) } // Match the specific exam ID
          },
          {
            $lookup: {
              from: 'questions',      // The collection to join (questions)
              localField: '_id',    // The field from 'exams' collection
              foreignField: 'examId',  // The field in 'questions' collection (examId)
              as: 'questions'          // Store the joined data in 'questions'
            }
          }
        ]).toArray();

        if (data.length === 0) {
          return res.status(404).render('error', { layout: false, statusCode: 404, title: 'পরীক্ষা পাওয়া যায়নি', message: 'এই পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
        }

        // If the user is logged in and has a saved submission for this exam,
        // show what they selected alongside the correct answer — and if it was
        // a custom session (random subset / range), only show those questions.
        let userAnswers = {};
        const userId = req.session.userId;
        if (userId && isValidObjectId(userId)) {
          const answerDoc = await db.collection('user_answers').findOne({
            examId: new ObjectId(examId),
            userId: new ObjectId(userId),
          });
          if (answerDoc && Array.isArray(answerDoc.userAnswers)) {
            answerDoc.userAnswers.forEach(a => { userAnswers[String(a.questionId)] = normalizeAnswer(a.selectedAnswer); });
          }
          if (answerDoc && Array.isArray(answerDoc.includedQuestions) && answerDoc.includedQuestions.length > 0) {
            const includedNumbers = new Set(answerDoc.includedQuestions);
            const exam = data[0];
            if (exam.questions && exam.questions[0] && Array.isArray(exam.questions[0].questions)) {
              exam.questions[0].questions = exam.questions[0].questions.filter(q => includedNumbers.has(q.number));
            }
          }
        }

        res.render('home/correctAnswer', {
          layout: false,
          data,
          examId,
          userAnswers,
        });
        
      } catch (err) {
        console.error('Error fetching data:', err);
        res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'তথ্য লোড করা যায়নি।' });
      }
};

// addOnequestionController

exports.addOnequestionController = async (req, res) => {
  const examId = req.params.examId;
  try {
    if (!isValidObjectId(examId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
    }
    const db = await connectToDB();
    const exam = await db.collection('exams').findOne({ _id: new ObjectId(examId) });
    if (!exam) {
      return res.status(404).render('error', { layout: false, statusCode: 404, title: 'পরীক্ষা পাওয়া যায়নি', message: 'এই পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
    }
    const existing = await db.collection('questions').findOne({ examId: new ObjectId(examId) });
    res.render('home/addOneQuestion', {
        layout: './layouts/admin',
        examId,
        exam,
        currentCount: existing ? existing.questions.length : 0,
        added: req.query.added === '1',
    });
  } catch (error) {
    console.error('Error loading add-question form:', error);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'ফর্মটি লোড করা যায়নি।' });
  }
}



// Route to handle form submission
exports.submitOnequestionController = async (req, res) => {

  try {
      const { examId, question1, option_a_1, option_b_1, option_c_1, option_d_1, correct_answer_1, explanation_1 } = req.body;

    if (!isValidObjectId(examId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
    }

    const fieldsMissing = !isNonEmptyString(question1) || !isNonEmptyString(option_a_1) || !isNonEmptyString(option_b_1) ||
      !isNonEmptyString(option_c_1) || !isNonEmptyString(option_d_1) || !isNonEmptyString(correct_answer_1);

    if (fieldsMissing) {
      const db = await connectToDB();
      const exam = await db.collection('exams').findOne({ _id: new ObjectId(examId) });
      const existing = await db.collection('questions').findOne({ examId: new ObjectId(examId) });
      return res.status(400).render('home/addOneQuestion', {
        layout: './layouts/admin',
        examId,
        exam,
        currentCount: existing ? existing.questions.length : 0,
        added: false,
        error: 'প্রশ্ন, চারটি অপশন এবং সঠিক উত্তর — সবগুলো দিতে হবে।',
        prefill: { question1, option_a_1, option_b_1, option_c_1, option_d_1, correct_answer_1, explanation_1 },
      });
    }

    // Connect to the database
    const db = await connectToDB();
    const questionsCollection = db.collection('questions');
    const examsCollection = db.collection('exams');
    const examObjectId = new ObjectId(examId);

    // Fetch the exam's question document, if one exists yet
    const existing = await questionsCollection.findOne({ examId: examObjectId });
    const nextQuestionNumber = existing ? existing.questions.length + 1 : 1;

    // Prepare the new question to be added
    const newQuestion = {
      number: nextQuestionNumber,  // Dynamically set the question number
      text: question1,
      options: {
        a: option_a_1,
        b: option_b_1,
        c: option_c_1,
        d: option_d_1,
      },
      correctAnswer: normalizeAnswer(correct_answer_1),  // The correct option selected by the user
      explanation: isNonEmptyString(explanation_1) ? explanation_1.trim() : '',
    };

    if (existing) {
      // Append to the existing question set
      await questionsCollection.updateOne(
        { examId: examObjectId },
        { $push: { questions: newQuestion } }
      );
    } else {
      // No questions yet for this exam — create the document
      await questionsCollection.insertOne({ examId: examObjectId, questions: [newQuestion] });
    }

    // Keep the exam's numberOfQuestions field in sync
    await examsCollection.updateOne(
      { _id: examObjectId },
      { $set: { numberOfQuestions: nextQuestionNumber } }
    );

    // Back to the same form so the admin can keep adding questions
    res.redirect(`/exam/${examId}?added=1`);
  } catch (error) {
    console.error('Error adding question:', error);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'প্রশ্নটি যোগ করা যায়নি।' });
  }
};


// List every question that belongs to an exam, with edit/delete actions per question
exports.getManageQuestionsController = async (req, res) => {
  try {
    const examId = req.params.examId;
    if (!isValidObjectId(examId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
    }
    const db = await connectToDB();
    const exam = await db.collection('exams').findOne({ _id: new ObjectId(examId) });
    if (!exam) {
      return res.status(404).render('error', { layout: false, statusCode: 404, title: 'পরীক্ষা পাওয়া যায়নি', message: 'এই পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
    }
    const questionsDoc = await db.collection('questions').findOne({ examId: new ObjectId(examId) });

    res.render('home/manageQuestions', {
      layout: './layouts/admin',
      exam,
      examId,
      questions: questionsDoc ? questionsDoc.questions : [],
      deleted: req.query.deleted === '1',
      updated: req.query.updated === '1',
    });
  } catch (error) {
    console.error('Error loading questions:', error);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'প্রশ্নগুলো লোড করা যায়নি।' });
  }
};

// Render the edit form for one specific question (identified by its array index)
exports.getEditQuestionController = async (req, res) => {
  try {
    const { examId, qIndex } = req.params;
    if (!isValidObjectId(examId) || !isValidInteger(qIndex) || Number(qIndex) < 0) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'লিঙ্কটি সঠিক নয়।' });
    }
    const db = await connectToDB();
    const exam = await db.collection('exams').findOne({ _id: new ObjectId(examId) });
    const questionsDoc = await db.collection('questions').findOne({ examId: new ObjectId(examId) });

    const index = parseInt(qIndex, 10);
    const question = questionsDoc && questionsDoc.questions[index];

    if (!exam || !question) {
      return res.status(404).render('error', { layout: false, statusCode: 404, title: 'প্রশ্ন পাওয়া যায়নি', message: 'এই প্রশ্নটি খুঁজে পাওয়া যায়নি।' });
    }

    res.render('home/editQuestion', {
      layout: './layouts/admin',
      exam,
      examId,
      qIndex: index,
      question,
    });
  } catch (error) {
    console.error('Error loading question for edit:', error);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'প্রশ্নটি লোড করা যায়নি।' });
  }
};

// Save edits made to one specific question
exports.postEditQuestionController = async (req, res) => {
  try {
    const { examId, qIndex } = req.params;
    const { questionText, option_a, option_b, option_c, option_d, correctAnswer, explanation } = req.body;
    const index = parseInt(qIndex, 10);

    if (!isValidObjectId(examId) || !isValidInteger(qIndex) || index < 0) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'লিঙ্কটি সঠিক নয়।' });
    }

    const db = await connectToDB();

    const fieldsMissing = !isNonEmptyString(questionText) || !isNonEmptyString(option_a) || !isNonEmptyString(option_b) ||
      !isNonEmptyString(option_c) || !isNonEmptyString(option_d) || !isNonEmptyString(correctAnswer);

    if (fieldsMissing) {
      const exam = await db.collection('exams').findOne({ _id: new ObjectId(examId) });
      return res.status(400).render('home/editQuestion', {
        layout: './layouts/admin',
        exam,
        examId,
        qIndex: index,
        question: {
          text: questionText,
          options: { a: option_a, b: option_b, c: option_c, d: option_d },
          correctAnswer,
          explanation,
        },
        error: 'প্রশ্ন, চারটি অপশন এবং সঠিক উত্তর — সবগুলো দিতে হবে।',
      });
    }

    const updatedQuestion = {
      text: questionText,
      options: { a: option_a, b: option_b, c: option_c, d: option_d },
      correctAnswer: normalizeAnswer(correctAnswer),
      explanation: isNonEmptyString(explanation) ? explanation.trim() : '',
    };

    const result = await db.collection('questions').updateOne(
      { examId: new ObjectId(examId) },
      {
        $set: {
          [`questions.${index}.text`]: updatedQuestion.text,
          [`questions.${index}.options`]: updatedQuestion.options,
          [`questions.${index}.correctAnswer`]: updatedQuestion.correctAnswer,
          [`questions.${index}.explanation`]: updatedQuestion.explanation,
        },
      }
    );

    if (result.matchedCount === 0) {
      return res.status(404).render('error', { layout: false, statusCode: 404, title: 'প্রশ্ন পাওয়া যায়নি', message: 'এই প্রশ্নটি খুঁজে পাওয়া যায়নি।' });
    }

    res.redirect(`/exam/${examId}/manage-questions?updated=1`);
  } catch (error) {
    console.error('Error updating question:', error);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'প্রশ্নটি আপডেট করা যায়নি।' });
  }
};

// Delete one specific question and renumber the remaining ones
exports.deleteQuestionController = async (req, res) => {
  try {
    const { examId, qIndex } = req.params;
    const index = parseInt(qIndex, 10);

    if (!isValidObjectId(examId) || !isValidInteger(qIndex) || index < 0) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'লিঙ্কটি সঠিক নয়।' });
    }

    const db = await connectToDB();
    const questionsDoc = await db.collection('questions').findOne({ examId: new ObjectId(examId) });

    if (!questionsDoc || !questionsDoc.questions[index]) {
      return res.status(404).render('error', { layout: false, statusCode: 404, title: 'প্রশ্ন পাওয়া যায়নি', message: 'এই প্রশ্নটি খুঁজে পাওয়া যায়নি।' });
    }

    const remaining = questionsDoc.questions
      .filter((_, i) => i !== index)
      .map((q, i) => ({ ...q, number: i + 1 }));

    await db.collection('questions').updateOne(
      { examId: new ObjectId(examId) },
      { $set: { questions: remaining } }
    );

    await db.collection('exams').updateOne(
      { _id: new ObjectId(examId) },
      { $set: { numberOfQuestions: remaining.length } }
    );

    res.redirect(`/exam/${examId}/manage-questions?deleted=1`);
  } catch (error) {
    console.error('Error deleting question:', error);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'প্রশ্নটি মুছে ফেলা যায়নি।' });
  }
};


exports.allMarksController = async (req, res) => {
  const { examId, userId } = req.params;
  try {
    if (!isValidObjectId(examId) || !isValidObjectId(userId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'লিঙ্কটি সঠিক নয়।' });
    }
    const db = await connectToDB();

    const data = await db.collection('results').aggregate([
      {
        $match: {
          examId: new ObjectId(examId),   // Match the provided examId
          userId: new ObjectId(userId)    // Match the provided userId
        }
      },
      {
        $lookup: {
          from: 'user_auth',               // Join with the 'user_auth' collection
          localField: 'userId',            // Field in 'results' collection
          foreignField: '_id',             // Field in 'user_auth' collection
          as: 'userDetails'                // Store joined data in 'userDetails'
        }
      },
      {
        $lookup: {
          from: 'exams',                   // Join with the 'exams' collection
          localField: 'examId',            // Field in 'results' collection
          foreignField: '_id',             // Field in 'exams' collection
          as: 'examDetails'                // Store joined data in 'examDetails'
        }
      },
      {
        $sort: { _id: -1 }                 // Sort by _id in descending order to get the last inserted document
      },
      {
        $limit: 1                          // Limit to the last document only
      }
    ]).toArray();

    if(data.length==0){
      res.render('home/examNotGiven', {
        layout: './layouts/admin',
        result: "You are not given the exam"
    });
    }else{
      const r = data[0];
      const obtainedMarks = (typeof r.obtainedMarks === 'number') ? r.obtainedMarks : r.score;
      const maxMarks = (typeof r.maxMarks === 'number') ? r.maxMarks : (r.examDetails[0] ? r.examDetails[0].numberOfQuestions : r.totalQuestions);
      res.render('home/allMarks', {
        layout: './layouts/admin',
        result: r,
        obtainedMarks,
        maxMarks,
    });
  }

  } catch (err) {
    console.error('Error fetching data:', err);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'ফলাফল লোড করা যায়নি।' });
  }
}



// subjectWiseMarksController

exports.subjectWiseMarksController = async (req, res) => {
  try {
    const db = await connectToDB();
    const userId =  req.session.userId;

    const exams = await db.collection('exams').find({}).toArray();

    let examRows = exams.map(exam => ({ exam, result: null, breakdown: [] }));

    if (userId && isValidObjectId(userId)) {
      const formattedUserId = new ObjectId(userId);
      const examIds = exams.map(e => e._id);

      // Latest result per exam for this user (there can be multiple attempts;
      // take the most recently inserted one per examId).
      const resultDocs = await db.collection('results').aggregate([
        { $match: { userId: formattedUserId, examId: { $in: examIds } } },
        { $sort: { _id: -1 } },
        { $group: { _id: '$examId', doc: { $first: '$$ROOT' } } }
      ]).toArray();
      const resultByExam = new Map(resultDocs.map(r => [String(r._id), r.doc]));

      // This user's saved (latest) answers per exam
      const answerDocs = await db.collection('user_answers').find({ userId: formattedUserId, examId: { $in: examIds } }).toArray();
      const answerByExam = new Map(answerDocs.map(a => [String(a.examId), a]));

      // Question sets per exam, to build the question-by-question breakdown
      const questionDocs = await db.collection('questions').find({ examId: { $in: examIds } }).toArray();
      const questionsByExam = new Map(questionDocs.map(q => [String(q.examId), q.questions]));

      examRows = exams.map(exam => {
        const key = String(exam._id);
        const result = resultByExam.get(key) || null;
        const answerDoc = answerByExam.get(key) || null;
        let questions = questionsByExam.get(key) || [];
        if (answerDoc && Array.isArray(answerDoc.includedQuestions) && answerDoc.includedQuestions.length > 0) {
          const includedNumbers = new Set(answerDoc.includedQuestions);
          questions = questions.filter(q => includedNumbers.has(q.number));
        }
        const breakdown = buildAnswerBreakdown(questions, answerDoc);
        return { exam, result, breakdown };
      });
    }

    res.render('home/subjectWiseMarks', { 
      examRows, 
      layout: false,
      userId 
    }); 
  } catch (err) {
    console.error('Error fetching exams:', err);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'পরীক্ষাগুলো লোড করা যায়নি।' });
  }
}

exports.getExcelFormController = async (req, res) => {
  const examId = req.params.examId;
  if (!isValidObjectId(examId)) {
    return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
  }

  res.render('home/excelForm', {
    layout: './layouts/admin',
    examId 
  });
};





exports.postExcelFormController = async (req, res) => {
  try {
      // Check if a file was uploaded
      if (!req.files || !req.files.excel) {
          return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ফাইল পাওয়া যায়নি', message: 'কোনো ফাইল আপলোড করা হয়নি।' });
      }

      const examId = req.params.examId; // Get examId from URL parameter
      if (!isValidObjectId(examId)) {
          return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
      }

      const file = req.files.excel; // Get the uploaded file

      // Read the Excel file from memory buffer
      let workbook;
      try {
        workbook = xlsx.read(file.data, { type: 'buffer' });
      } catch (parseErr) {
        console.error('Error parsing excel file:', parseErr);
        return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ফাইলটি পড়া যায়নি', message: 'এক্সেল ফাইলটি সঠিক ফরম্যাটে নেই।' });
      }

      const worksheet = workbook.Sheets[workbook.SheetNames[0]];
      const data = xlsx.utils.sheet_to_json(worksheet);

      if (!Array.isArray(data) || data.length === 0) {
        return res.status(400).render('error', { layout: false, statusCode: 400, title: 'কোনো প্রশ্ন পাওয়া যায়নি', message: 'ফাইলে কোনো প্রশ্ন খুঁজে পাওয়া যায়নি। কলামগুলো ঠিক আছে কিনা যাচাই করুন (Question, Option_A, Option_B, Option_C, Option_D, Answer, ও ঐচ্ছিক Explanation)।' });
      }

      // Format examId and questions
      const formattedExamId = new ObjectId(examId);
      const formattedQuestions = data.map((item, index) => ({
          number: index + 1,
          text: item.Question,
          options: {
              a: item.Option_A,
              b: item.Option_B,
              c: item.Option_C,
              d: item.Option_D
          },
          correctAnswer: normalizeAnswer(item.Answer),
          explanation: isNonEmptyString(item.Explanation) ? String(item.Explanation).trim() : ''
      }));

      const invalidRow = formattedQuestions.findIndex(q =>
        !isNonEmptyString(q.text) || !isNonEmptyString(q.options.a) || !isNonEmptyString(q.options.b) ||
        !isNonEmptyString(q.options.c) || !isNonEmptyString(q.options.d) || !isNonEmptyString(q.correctAnswer)
      );
      if (invalidRow !== -1) {
        return res.status(400).render('error', {
          layout: false, statusCode: 400,
          title: 'অসম্পূর্ণ সারি',
          message: `সারি ${invalidRow + 1}-এ প্রশ্ন, চারটি অপশন বা সঠিক উত্তরের কোনো একটি ফাঁকা আছে।`,
        });
      }

      // Connect to MongoDB
      const db = await connectToDB();
      const questionsCollection = db.collection('questions');

      // Find the existing exam document
      const existingExam = await questionsCollection.findOne({ examId: formattedExamId });
      let totalQuestions = formattedQuestions.length;

      if (existingExam) {
          // If questions exist, find the current length
          const currentLength = existingExam.questions.length;

          // Update the numbering of new questions
          const updatedQuestions = formattedQuestions.map((q, i) => ({
              ...q,
              number: currentLength + i + 1
          }));

          // Append new questions to the existing array
          await questionsCollection.updateOne(
              { examId: formattedExamId },
              { $push: { questions: { $each: updatedQuestions } } }
          );
          totalQuestions = currentLength + updatedQuestions.length;
      } else {
          // Insert as a new document
          await questionsCollection.insertOne({ examId: formattedExamId, questions: formattedQuestions });
      }

      // Keep the exam's numberOfQuestions field in sync
      await db.collection('exams').updateOne(
        { _id: formattedExamId },
        { $set: { numberOfQuestions: totalQuestions } }
      );

      res.redirect('/dashboard'); // Redirect to dashboard

  } catch (err) {
      console.error('Error importing excel:', err);
      res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'ফাইলটি প্রসেস করা যায়নি।' });
  }
};


exports.uniqueSubjects = async (req, res) => {
  try {
      const db = await connectToDB(); // Connect to the database
      const collection = db.collection("exams"); // Assuming a collection called "exams"
      const uniqueSubjects = await collection.distinct("subjectName"); // Get unique subject names, id  
      
      res.render('home/index', {
          layout: './layouts/admin',
          subjects: uniqueSubjects,
          userId: req.session.userId || null,
          email: req.session.email || null
      });
  } catch (error) {
      console.error("Error fetching unique subjects:", error);
      res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'বিষয়গুলো লোড করা যায়নি।' });
  }
};

exports.getSingleSubject = async (req, res) => {
  try {
      const subjectName = req.params.subjectName;
      if (!isNonEmptyString(subjectName)) {
        return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'বিষয়ের নামটি সঠিক নয়।' });
      }
      const db = await connectToDB(); 
      const collection = db.collection("exams"); 
      const exams = await collection.find({ subjectName: subjectName }).toArray();
      res.render('home/singleSubject', {
          layout: './layouts/admin',
          subjectName,
          exams
      });
  } catch (error) {
      console.error("Error fetching exams for subject:", error);
      res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'পরীক্ষাগুলো লোড করা যায়নি।' });
  }
};

exports.getPracticeQuestions = async (req, res) => {
try {
    const examId = req.params.examId;
    if (!isValidObjectId(examId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
    }
    const db = await connectToDB();
    const data = await db.collection('exams').aggregate([
      {
        $match: { _id: new ObjectId(examId) } // Match the specific exam ID
      },
      {
        $lookup: {
          from: 'questions',      // The collection to join (questions)
          localField: '_id',    // The field from 'exams' collection
          foreignField: 'examId',  // The field in 'questions' collection (examId)
          as: 'questions'          // Store the joined data in 'questions'
        }
      }
    ]).toArray();

    if (data.length === 0) {
      return res.status(404).render('error', { layout: false, statusCode: 404, title: 'পরীক্ষা পাওয়া যায়নি', message: 'এই পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
    }

    const exam = data[0];
    if (exam.questions && exam.questions[0] && Array.isArray(exam.questions[0].questions)) {
      exam.questions[0].questions = selectQuestions(exam.questions[0].questions, req.query);
    }
    const durationOverride = parseDurationOverride(req.query.duration);
    if (durationOverride) {
      exam.examDuration = durationOverride;
    }

    res.render('home/practiceQuestions', {
      layout: false,
       data,
       examId 
    });
    
  } catch (err) {
    console.error('Error fetching data:', err);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'পরীক্ষাটি লোড করা যায়নি।' });
  }
};


// getAllSubjects
exports.getAllSubjects = async (req, res) => {
  try {
    const db = await connectToDB(); // Connect to the database
    const collection = db.collection("exams"); // Assuming a collection called "exams"
    const subjects = await collection.distinct("subjectName"); // Get unique subject names    
    res.render('home/allSubjects', {
      layout: './layouts/admin',
      subjects
    });
  } catch (error) {
    console.error("Error fetching unique subjects:", error);
      res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'বিষয়গুলো লোড করা যায়নি।' });
  }
};

exports.getLeaderboard = async (req, res) => {
  try { 
    const db = await connectToDB();
    // 1️⃣ Get total number of questions (total possible score)
    const totalQuestionsArr = await db.collection('questions').aggregate([
      { $project: { questionCount: { $size: "$questions" } } },
      { $group: { _id: null, totalQuestions: { $sum: "$questionCount" } } }
    ]).toArray();
    const totalQuestions = totalQuestionsArr[0]?.totalQuestions || 0;
    // console.log("Total Questions:", totalQuestions);
    // 2️⃣ Get total score per user
let userScores = await db.collection('results').aggregate([
  {
    $group: {
      _id: "$userId",
      totalScore: { $sum: { $ifNull: ["$obtainedMarks", "$score"] } }
    }
  },
  {
    $lookup: {
      from: "user_auth",             // collection to join
      localField: "_id",             // _id from the grouped results (userId)
      foreignField: "_id",           // _id in user_auth collection
      as: "userDetails"
    }
  },
  { $unwind: "$userDetails" },      // flatten userDetails array
  {
    $project: {
      _id: 0,
      userId: "$_id",
      totalScore: 1,
      email: "$userDetails.email"   // include email from user_auth
    }
  }
]).toArray();

console.log(userScores);

    // console.log("User Scores before percentage:", userScores);

    // 3️⃣ Calculate percentage in JS and sort descending (guard against divide-by-zero)
    userScores = userScores.map(u => ({
      ...u,
      percentage: totalQuestions > 0 ? (u.totalScore / totalQuestions) * 100 : 0
    }))
    .sort((a, b) => b.totalScore - a.totalScore) // sort descending by marks
    .map((u, index) => ({ ...u, rank: index + 1 })); // add rank

    res.render('./home/leaderboard', { userScores , layout: './layouts/admin' });

  } catch (err) {
    console.error(err);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'র‍্যাঙ্কিং লোড করা যায়নি।' });
  } 
};  

// getAnswers
exports.getAnswers = async (req, res) => {
try {
    const examId = req.params.examId;
    if (!isValidObjectId(examId)) {
      return res.status(400).render('error', { layout: false, statusCode: 400, title: 'ভুল লিঙ্ক', message: 'পরীক্ষার আইডিটি সঠিক নয়।' });
    }
    const db = await connectToDB();
    const data = await db.collection('exams').aggregate([
      {
        $match: { _id: new ObjectId(examId) } // Match the specific exam ID
      },
      {
        $lookup: {
          from: 'questions',      // The collection to join (questions)
          localField: '_id',    // The field from 'exams' collection
          foreignField: 'examId',  // The field in 'questions' collection (examId)
          as: 'questions'          // Store the joined data in 'questions'
        }
      }
    ]).toArray();

    if (data.length === 0) {
      return res.status(404).render('error', { layout: false, statusCode: 404, title: 'পরীক্ষা পাওয়া যায়নি', message: 'এই পরীক্ষাটি খুঁজে পাওয়া যায়নি।' });
    }

    res.render('home/questionAnswers', {
      layout: false,
       data,
       examId 
    });
    
  } catch (err) {
    console.error('Error fetching data:', err);
    res.status(500).render('error', { layout: false, statusCode: 500, title: 'কিছু একটা ভুল হয়েছে', message: 'উত্তরগুলো লোড করা যায়নি।' });
  }
};